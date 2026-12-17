import "server-only";

import { parseScoreBands, type InstructionsMeta, type Metric } from "@playnex/core";
import { aiConfig, priceOf } from "./ai-openai";
import type { createClient } from "./supabase/server";
import { coachMethodology, strokeGuides } from "./vision";
import { buildVisionRequest, sheetPaths } from "./vision-visual";

/**
 * GNOHUB · Laboratorio de calibración (solo administración, con la sesión del administrador:
 * todo pasa por los permisos de Supabase). No toca evaluaciones históricas ni las de los jugadores.
 */
type DB = Awaited<ReturnType<typeof createClient>>;

export type LabConfig = {
  source: "stored" | "video";
  frames: number;
  resolution: number;
  grouping: "sheets" | "single" | "mixed";
  version: "v1" | "v2";
  /** «current» (PROMPT MAESTRO de la V1), «v2» (versión neutral) o un id del historial. */
  prompt: string;
  model: string;
  repetitions: number;
  maxUsd: number;
};

export const PRESETS: Record<"A" | "B" | "C", Partial<LabConfig>> = {
  A: { source: "video", frames: 24, resolution: 280, grouping: "sheets" },
  B: { source: "video", frames: 24, resolution: 512, grouping: "single" },
  C: { source: "video", frames: 24, resolution: 280, grouping: "mixed" },
};

/** Valida la configuración que llega del navegador. */
export function parseConfig(x: unknown): LabConfig | null {
  const c = (x ?? {}) as Partial<LabConfig>;
  const n = (v: unknown, lo: number, hi: number, d: number) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);
  if (c.source !== "stored" && c.source !== "video") return null;
  if (!/^[a-z0-9.\-:_]{2,80}$/i.test(String(c.model ?? ""))) return null;
  return {
    source: c.source,
    frames: n(c.frames, 4, 24, 24),
    resolution: n(c.resolution, 128, 1024, 280),
    grouping: c.grouping === "single" || c.grouping === "mixed" ? c.grouping : "sheets",
    version: c.version === "v1" ? "v1" : "v2",
    prompt: /^(current|v2|\d{1,12})$/.test(String(c.prompt)) ? String(c.prompt) : "v2",
    model: String(c.model),
    repetitions: n(c.repetitions, 1, 3, 1),
    maxUsd: Math.max(0.01, Math.min(2, Number(c.maxUsd) || 0.6)),
  };
}

/** Tokens de una imagen en detalle alto (fórmula publicada de OpenAI: es una ESTIMACIÓN). */
export function imageTokens(w: number, h: number): number {
  let W = w;
  let H = h;
  const fit = Math.min(1, 2048 / Math.max(W, H));
  W *= fit;
  H *= fit;
  const short = Math.min(W, H);
  if (short > 768) {
    W *= 768 / short;
    H *= 768 / short;
  }
  return 85 + 170 * Math.ceil(W / 512) * Math.ceil(H / 512);
}

/** Tamaño de un JPEG leyendo su cabecera (sin descodificarlo). */
export function jpegSize(buf: Uint8Array): { w: number; h: number } | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1]!;
    const len = (buf[i + 2]! << 8) + buf[i + 3]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (buf[i + 5]! << 8) + buf[i + 6]!, w: (buf[i + 7]! << 8) + buf[i + 8]! };
    i += 2 + len;
  }
  return null;
}

/** Hojas guardadas del análisis con su tamaño real. */
export async function storedSheetSizes(supabase: DB, keyframesPath: string | null): Promise<{ path: string; w: number; h: number }[]> {
  const out: { path: string; w: number; h: number }[] = [];
  for (const p of sheetPaths(keyframesPath)) {
    const { data } = await supabase.storage.from("vision-frames").download(p);
    if (!data) continue;
    const s = jpegSize(new Uint8Array(await data.arrayBuffer()));
    if (s) out.push({ path: p, ...s });
  }
  return out;
}

/** Presupuesto de la sesión de validación: gastado (real) + reservado (pruebas en marcha). */
export async function labBudget(supabase: DB): Promise<{ limit: number; since: string; spent: number; reserved: number; remaining: number }> {
  const { data: b } = await supabase.from("ai_settings").select("value").eq("key", "lab_budget").maybeSingle();
  const cfg = (b?.value ?? {}) as { limit_usd?: number; since?: string };
  const limit = Number(cfg.limit_usd ?? 2);
  const since = cfg.since ?? "2026-12-17T00:00:00Z";
  const { data } = await supabase.from("vision_lab_runs").select("status, cost_usd, estimate_usd").gte("created_at", since);
  const rows = (data ?? []) as { status: string; cost_usd: number | string; estimate_usd: number | string }[];
  const spent = rows.reduce((a, r) => a + Number(r.cost_usd), 0);
  const reserved = rows.filter((r) => r.status === "running" || r.status === "finishing").reduce((a, r) => a + Number(r.estimate_usd), 0);
  return { limit, since, spent, reserved, remaining: Math.max(0, limit - spent - reserved) };
}

/** Modelos de OpenAI disponibles con la clave del servidor (sin gastar tokens). */
export async function listModels(): Promise<string[]> {
  const cfg = aiConfig();
  if (!cfg) return [];
  const res = await fetch("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${cfg.key}` }, signal: AbortSignal.timeout(10000), cache: "no-store" }).catch(() => null);
  const j = ((await res?.json().catch(() => null)) ?? {}) as { data?: { id: string }[] };
  const ids = (j.data ?? []).map((m) => m.id).filter((id) => /^gpt-/.test(id) && !/(audio|realtime|tts|transcribe|search|image|embedding)/.test(id));
  return [...new Set([cfg.model, ...ids])].sort();
}

/** Salida media (tokens) de evaluaciones anteriores de la misma versión, para estimar. */
export async function typicalOutput(supabase: DB, version: "v1" | "v2"): Promise<number> {
  const { data } = await supabase.from("vision_lab_runs").select("usage, config").eq("kind", "eval").eq("status", "completed").limit(50);
  const outs = ((data ?? []) as { usage: { output?: number } | null; config: { version?: string } }[]).filter((r) => r.config.version === version && r.usage?.output).map((r) => r.usage!.output!);
  if (outs.length) return Math.round(outs.reduce((a, b) => a + b, 0) / outs.length);
  return version === "v1" ? 5749 : 8000; // v1: medida real del análisis de 75,5; v2: supuesto prudente
}

/**
 * Petición de evaluación del laboratorio: misma construcción que producción (buildVisionRequest),
 * SIN notas anteriores, nivel ni identidad del jugador. Devuelve también el texto del PROMPT
 * MAESTRO elegido y el coste estimado.
 */
export async function buildLabRequest(
  supabase: DB,
  analysisId: string,
  cfg: LabConfig,
  images: { w: number; h: number }[] | "stored",
) {
  const { data: an } = await supabase
    .from("vision_analyses")
    .select("id, user_id, keyframes_path, contact_t, vision_videos(stroke, camera_view, laterality, perspective_deg)")
    .eq("id", analysisId)
    .maybeSingle();
  if (!an) return null;
  const vid = an.vision_videos as unknown as { stroke: string; camera_view: string | null; laterality: "left" | "right" | null; perspective_deg: number | null };
  // Mediciones: exactamente las que se enviaron en la evaluación original (constantes entre pruebas)
  const { data: orig } = await supabase.from("ai_calls").select("request").eq("analysis_id", analysisId).eq("task", "vision_review").eq("status", "ok").order("created_at").limit(1).maybeSingle();
  let sent = ((orig?.request ?? {}) as { measurements?: { code: string; value: number; unit: string; kind: Metric["kind"]; confidence: number }[] }).measurements;
  if (!sent) {
    const { data: ms } = await supabase.from("vision_metrics").select("code, value, unit, kind, confidence").eq("analysis_id", analysisId);
    sent = ((ms ?? []) as { code: string; value: number | null; unit: string; kind: Metric["kind"]; confidence: number }[])
      .filter((m) => m.value !== null && m.kind !== "not_evaluable" && !m.code.startsWith("ai_"))
      .map((m) => ({ ...m, value: Number(m.value) }));
  }
  const metrics: Metric[] = (sent ?? []).map((m) => ({ code: m.code, value: m.value, unit: m.unit, kind: m.kind, confidence: m.confidence, frames: 0 }));
  // PROMPT MAESTRO elegido
  let promptOverride: { text: string; meta: Partial<InstructionsMeta> | null; label: string } | null = null;
  if (cfg.prompt === "current" || cfg.prompt === "v2") {
    const key = cfg.prompt === "current" ? "vision_instructions" : "vision_instructions_v2";
    const [{ data: v }, { data: m }] = await Promise.all([
      supabase.from("ai_settings").select("value").eq("key", key).maybeSingle(),
      supabase.from("ai_settings").select("value").eq("key", `${key}_meta`).maybeSingle(),
    ]);
    if (typeof v?.value === "string") promptOverride = { text: v.value, meta: (m?.value ?? null) as Partial<InstructionsMeta> | null, label: cfg.prompt };
  } else {
    const { data: h } = await supabase.from("ai_settings_history").select("key, value, meta, saved_at").eq("id", Number(cfg.prompt)).maybeSingle();
    if (h && typeof h.value === "string") promptOverride = { text: h.value, meta: (h.meta ?? null) as Partial<InstructionsMeta> | null, label: `historial #${cfg.prompt} (${String(h.key)})` };
  }
  const guide = (await strokeGuides(supabase)).find((g) => g.stroke === vid.stroke) ?? null;
  const coach = await coachMethodology(supabase, an.user_id).catch(() => null);
  const { data: pub } = await supabase.rpc("ai_public_settings");
  const req = await buildVisionRequest(supabase, {
    keyframesPath: an.keyframes_path as string,
    stroke: vid.stroke,
    strokeName: guide?.name ?? vid.stroke.replace(/_/g, " "),
    guide,
    coachText: coach?.text ?? null,
    metrics,
    perspectiveDeg: vid.perspective_deg,
    laterality: vid.laterality,
    view: vid.camera_view,
    version: cfg.version,
    bands: parseScoreBands((pub as { vision_score_bands?: unknown } | null)?.vision_score_bands),
    promptOverride,
  });
  if (!req) return null;
  const text = (req.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
  const stored = (req.content as { type: string; data?: string; path?: string }[]).filter((c) => c.type === "image") as { type: "image"; data: string; path: string }[];
  const sizes = images === "stored" ? await storedSheetSizes(supabase, an.keyframes_path) : images;
  const inTok = Math.round((req.system.length + text.length + 400) / 3.6) + sizes.reduce((a, s) => a + imageTokens(s.w, s.h), 0);
  const outTok = await typicalOutput(supabase, cfg.version);
  const price = priceOf(cfg.model);
  const estimate = ((inTok * price.input + outTok * price.output) / 1_000_000) * cfg.repetitions;
  return { req, text, stored, estimate, inTok, outTok, priceKnown: /astra/.test(cfg.model), ownerId: an.user_id as string, stroke: vid.stroke };
}

/** Descripción de las imágenes de la prueba (se añade al mensaje; las instrucciones no cambian). */
export function layoutText(cfg: LabConfig): string {
  if (cfg.source === "stored")
    return "FORMATO DE IMÁGENES DE ESTA PRUEBA: las hojas guardadas con el análisis (12 fotogramas cada una, en orden). Si hay 4 hojas: la 1 es el vídeo completo (tiempo desde el inicio) y las 2-4, cámara lenta cada 1/18 s respecto al impacto (puede haber repetidos).";
  if (cfg.grouping === "single") return `FORMATO DE IMÁGENES DE ESTA PRUEBA: cada fotograma original va como imagen suelta de hasta ${cfg.resolution} px de ancho, en orden temporal (su tiempo está en la etiqueta).`;
  if (cfg.grouping === "mixed")
    return `FORMATO DE IMÁGENES DE ESTA PRUEBA: primero hojas (4 × 3) con los fotogramas originales de preparación y terminación (${cfg.resolution} px); después, como imágenes sueltas de 512 px, los 8 fotogramas más próximos al impacto. Ordena todos por la etiqueta de tiempo.`;
  return `FORMATO DE IMÁGENES DE ESTA PRUEBA: hojas de hasta 12 fotogramas originales (4 × 3, en orden), ${cfg.resolution} px de ancho cada uno.`;
}

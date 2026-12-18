import "server-only";

import { parseScoreBands, reserveStroke, sha256Hex, STROKE_CAP_USD, type InstructionsMeta, type Metric, type Reservation } from "@playnex/core";
import { aiConfig, priceKnown, priceOf } from "./ai-openai";
import type { createClient } from "./supabase/server";

import { coachMethodology, strokeGuides } from "./vision";
import { buildVisionRequest, sheetPaths } from "./vision-visual";

/**
 * GNOHUB · Laboratorio de calibración (solo administración, con la sesión del administrador:
 * todo pasa por los permisos de Supabase). No toca evaluaciones históricas ni las de los jugadores.
 */
type DB = Awaited<ReturnType<typeof createClient>>;

export type LabConfig = {
  /** stored: hojas guardadas del análisis · video: fotogramas nuevos del vídeo · frameset: los MISMOS fotogramas de una prueba anterior. */
  source: "stored" | "video" | "frameset";
  frameset: string | null;
  frames: number;
  resolution: number;
  grouping: "sheets" | "single" | "mixed";
  version: "v1" | "v2";
  /** V2 completa o V2 Essential (misma evaluación, respuesta más breve). */
  variant: "full" | "essential";
  /** Esfuerzo de razonamiento (producción: high). */
  effort: "high" | "medium";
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

/** Configuraciones de la comparación de modelos (fase 3): misma entrada, mismo PROMPT MAESTRO V2. */
export const COMPARE: Record<"A" | "B" | "C" | "D", Pick<LabConfig, "version" | "prompt" | "model" | "variant" | "effort">> = {
  A: { version: "v2", prompt: "v2", model: "gpt-6.3-astra", variant: "full", effort: "high" },
  B: { version: "v2", prompt: "v2", model: "gpt-6.3-astra", variant: "essential", effort: "high" },
  C: { version: "v2", prompt: "v2", model: "gpt-6.3-astra", variant: "essential", effort: "medium" },
  D: { version: "v2", prompt: "v2", model: "gpt-6.2-sol", variant: "essential", effort: "high" },
};
/** Letra A-D de una configuración guardada (las antiguas, sin variante ni esfuerzo, son V2 completa y alto). */
export function compareLetter(c: { version?: unknown; prompt?: unknown; model?: unknown; variant?: unknown; effort?: unknown }): "A" | "B" | "C" | "D" | null {
  const v = { version: c.version, prompt: c.prompt, model: c.model, variant: c.variant ?? "full", effort: c.effort ?? "high" };
  for (const [k, x] of Object.entries(COMPARE)) if (x.version === v.version && x.prompt === v.prompt && x.model === v.model && x.variant === v.variant && x.effort === v.effort) return k as "A";
  return null;
}

/** Valida la configuración que llega del navegador. */
export function parseConfig(x: unknown): LabConfig | null {
  const c = (x ?? {}) as Partial<LabConfig>;
  const n = (v: unknown, lo: number, hi: number, d: number) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);
  if (c.source !== "stored" && c.source !== "video" && c.source !== "frameset") return null;
  if (!/^[a-z0-9.\-:_]{2,80}$/i.test(String(c.model ?? ""))) return null;
  const frameset = /^[0-9a-f-]{36}$/i.test(String(c.frameset ?? "")) ? String(c.frameset) : null;
  if (c.source === "frameset" && !frameset) return null;
  const version = c.version === "v1" ? "v1" : "v2";
  return {
    source: c.source,
    frameset: c.source === "frameset" ? frameset : null,
    frames: n(c.frames, 4, 24, 24),
    resolution: n(c.resolution, 128, 1024, 280),
    grouping: c.grouping === "single" || c.grouping === "mixed" ? c.grouping : "sheets",
    version,
    variant: version === "v2" && c.variant === "essential" ? "essential" : "full",
    effort: c.effort === "medium" ? "medium" : "high",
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

/**
 * PERMISO DE GASTO del laboratorio: sin una autorización explícita y vigente de José (clave
 * «lab_spend_permission» en ai_settings: {approved: true, approved_by, until, max_usd}), ninguna
 * prueba de pago se ejecuta. Calcular costes sigue siendo gratis.
 */
export async function spendPermission(supabase: DB): Promise<{ ok: true; maxUsd: number; until: string; by: string } | { ok: false; reason: "missing" | "not_approved" | "expired" }> {
  const { data } = await supabase.from("ai_settings").select("value").eq("key", "lab_spend_permission").maybeSingle();
  const v = (data?.value ?? null) as { approved?: boolean; approved_by?: string; until?: string; max_usd?: number } | null;
  if (!v) return { ok: false, reason: "missing" };
  if (v.approved !== true || !v.approved_by) return { ok: false, reason: "not_approved" };
  if (!v.until || !(Date.parse(v.until) > Date.now())) return { ok: false, reason: "expired" };
  return { ok: true, maxUsd: Math.max(0, Number(v.max_usd) || 0), until: v.until, by: v.approved_by };
}

/**
 * Reserva del PEOR CASO de un golpe completo del laboratorio (≤ 0,30 USD): entrada fija como
 * escritura de caché, variable como entrada y salida máxima (con el razonamiento), sin reintentos
 * de pago. La salida mínima es la típica medida: por debajo se cortaría la evaluación.
 */
export function strokeReservation(model: string, built: { fixedTok: number; variableTok: number; outTok: number }): Reservation {
  return reserveStroke(
    {
      model,
      paidRetries: 0,
      calls: [{ name: "evaluación", freshInput: built.variableTok, cacheable: built.fixedTok, cacheHitExpected: false, maxOutput: Math.round(built.outTok * 1.5), minOutput: Math.round(built.outTok * 1.05), expectedOutput: built.outTok }],
    },
    STROKE_CAP_USD,
  );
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

/**
 * Salida media (tokens, incluido el razonamiento) de pruebas anteriores con la MISMA versión,
 * variante, esfuerzo y modelo. Sin datos, un supuesto prudente (por encima de lo esperado).
 */
export async function typicalOutput(supabase: DB, cfg: Pick<LabConfig, "version" | "variant" | "effort" | "model">): Promise<{ tokens: number; measured: number }> {
  const { data } = await supabase.from("vision_lab_runs").select("usage, config").eq("kind", "eval").eq("status", "completed").limit(100);
  const outs = ((data ?? []) as { usage: { output?: number } | null; config: { version?: string; variant?: string; effort?: string; model?: string } }[])
    .filter((r) => r.config.version === cfg.version && (r.config.variant ?? "full") === cfg.variant && (r.config.effort ?? "high") === cfg.effort && r.config.model === cfg.model && r.usage?.output)
    .map((r) => r.usage!.output!);
  if (outs.length) return { tokens: Math.round(outs.reduce((a, b) => a + b, 0) / outs.length), measured: outs.length };
  // v1: 5.749 medidos; V2 completa con Astra: 4.016 medidos (17-12-2026). Essential: supuesto prudente
  // (≈ 629 de razonamiento + ≈ 1.500 de respuesta, con margen); otros modelos razonan distinto → más margen.
  const astra = /astra/.test(cfg.model);
  const tokens = cfg.version === "v1" ? 5749 : cfg.variant === "full" ? (astra ? 4100 : 5000) : astra ? 2400 : 3000;
  return { tokens, measured: 0 };
}

/** Tokens aproximados de un texto en español (≈ 3,1 caracteres por token, calibrado con la prueba real). */
export const textTokens = (s: string) => Math.ceil(s.length / 3.1);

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
    variant: cfg.variant,
    bands: parseScoreBands((pub as { vision_score_bands?: unknown } | null)?.vision_score_bands),
    promptOverride,
  });
  if (!req) return null;
  const text = (req.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
  const stored = (req.content as { type: string; data?: string; path?: string }[]).filter((c) => c.type === "image") as { type: "image"; data: string; path: string }[];
  const sizes = images === "stored" ? await storedSheetSizes(supabase, an.keyframes_path) : images;
  // Bloques de la petición: 1 y 2 se guardan en caché; 3 (imágenes y datos del análisis), nunca
  const fixed = textTokens(req.system) + textTokens(req.stroke);
  const variable = textTokens(text) + 300 + sizes.reduce((a, s) => a + imageTokens(s.w, s.h), 0);
  const inTok = fixed + variable;
  const out = await typicalOutput(supabase, cfg);
  const outTok = out.tokens;
  const price = priceOf(cfg.model);
  // Peor caso (para reservar presupuesto): todas las repeticiones escriben la caché (sin lecturas)
  const cold = (fixed * price.write + variable * price.input + outTok * price.output) / 1_000_000;
  // Con caché: la 2.ª repetición y siguientes (en menos de 30 min) leen el bloque fijo
  const warm = (fixed * price.cached + variable * price.input + outTok * price.output) / 1_000_000;
  const estimate = cold * cfg.repetitions;
  const probable = cold + warm * (cfg.repetitions - 1);
  return { req, text, stored, estimate, probable, cold, warm, inTok, fixedTok: fixed, variableTok: variable, outTok, outMeasured: out.measured, priceKnown: priceKnown(cfg.model), ownerId: an.user_id as string, stroke: vid.stroke };
}

/** Descripción de las imágenes de la prueba (se añade al mensaje; las instrucciones no cambian). */
export function layoutText(cfg: Pick<LabConfig, "source" | "grouping" | "resolution">): string {
  if (cfg.source === "stored")
    return "FORMATO DE IMÁGENES DE ESTA PRUEBA: las hojas guardadas con el análisis (12 fotogramas cada una, en orden). Si hay 4 hojas: la 1 es el vídeo completo (tiempo desde el inicio) y las 2-4, cámara lenta cada 1/18 s respecto al impacto (puede haber repetidos).";
  if (cfg.grouping === "single") return `FORMATO DE IMÁGENES DE ESTA PRUEBA: cada fotograma original va como imagen suelta de hasta ${cfg.resolution} px de ancho, en orden temporal (su tiempo está en la etiqueta).`;
  if (cfg.grouping === "mixed")
    return `FORMATO DE IMÁGENES DE ESTA PRUEBA: primero hojas (4 × 3) con los fotogramas originales de preparación y terminación (${cfg.resolution} px); después, como imágenes sueltas de 512 px, los 8 fotogramas más próximos al impacto. Ordena todos por la etiqueta de tiempo.`;
  return `FORMATO DE IMÁGENES DE ESTA PRUEBA: hojas de hasta 12 fotogramas originales (4 × 3, en orden), ${cfg.resolution} px de ancho cada uno.`;
}

export type LabImage = { data: string; label: string; w: number; h: number };
export type FramesetSettings = { frames: number; resolution: number; grouping: LabConfig["grouping"] };

/**
 * Guarda (una sola vez) los fotogramas EXACTOS de una prueba, identificados por su huella SHA-256,
 * para repetir la comparación con otras configuraciones con la misma entrada.
 */
export async function saveFrameset(supabase: DB, analysisId: string, images: LabImage[], settings: FramesetSettings): Promise<{ id: string; sha256: string } | null> {
  const sha256 = await sha256Hex(JSON.stringify(images.map((i) => [i.label, i.w, i.h, i.data])));
  const { data: found } = await supabase.from("vision_lab_framesets").select("id").eq("analysis_id", analysisId).eq("sha256", sha256).maybeSingle();
  if (found) return { id: found.id as string, sha256 };
  const { data, error } = await supabase.from("vision_lab_framesets").insert({ analysis_id: analysisId, sha256, settings, images }).select("id").single();
  if (error || !data) return null;
  return { id: data.id as string, sha256 };
}

export async function loadFrameset(supabase: DB, id: string, analysisId: string): Promise<{ id: string; sha256: string; settings: FramesetSettings; images: LabImage[] } | null> {
  const { data } = await supabase.from("vision_lab_framesets").select("id, sha256, settings, images").eq("id", id).eq("analysis_id", analysisId).maybeSingle();
  if (!data) return null;
  return { id: data.id as string, sha256: data.sha256 as string, settings: data.settings as FramesetSettings, images: data.images as LabImage[] };
}

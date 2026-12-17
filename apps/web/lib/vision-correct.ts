import "server-only";

import { STROKES } from "@playnex/validation";
import { aiConfig, priceOf } from "./ai-openai";
import { imageTokens, storedSheetSizes, textTokens } from "./lab";
import type { createClient } from "./supabase/server";
import type { AnalysisPayload } from "./vision-finish";
import { jobRequest, pollJob, startJob, type JobView } from "./vision-job";

/**
 * CORREGIR Y VOLVER A EVALUAR sin volver a subir el vídeo: golpe, mano dominante, perspectiva o
 * simplemente una nueva evaluación (GNOHUB V2 para el equipo; la versión activa para jugadores).
 *
 * Se REUTILIZA (no depende del golpe elegido): el vídeo, el esqueleto fotograma a fotograma, el
 * instante del impacto, las hojas de fotogramas que ve OpenAI y las mediciones corporales.
 * Se REHACE con el golpe corregido: el perfil biomecánico, la regla del motor, los conocimientos,
 * la evaluación de OpenAI (GNOHUB V2 o V1, la que corresponda) y el motor biomecánico.
 * Se DESCARTA: la comprobación del golpe anterior (se hizo contra el golpe equivocado).
 *
 * Es un análisis NUEVO: el anterior y su evaluación no se modifican; solo se anota con qué golpe se
 * evaluó y cuál lo sustituye. La nueva evaluación no recibe la nota ni el texto de la anterior.
 */
type DB = Awaited<ReturnType<typeof createClient>>;

type Source = {
  analysis: Record<string, unknown> & { id: string; user_id: string; video_id: string; keyframes_path: string | null; stroke: string | null; superseded_by: string | null };
  video: Record<string, unknown> & { id: string; stroke: string; laterality: "right" | "left" | null };
  payload: AnalysisPayload;
};

export type Changes = { stroke: string; laterality: "right" | "left" | null; perspectiveDeg: 0 | 45 | 90 | 135 | 180 | null };
export type CorrectionCheck =
  | { ok: true; source: Source; before: Changes; after: Changes; changed: (keyof Changes)[] }
  | { ok: false; error: "not_found" | "invalid_stroke" | "invalid_value" | "busy" | "no_frames" | "already_corrected"; newId?: string };

const PERSPECTIVES = [0, 45, 90, 135, 180] as const;

/** Comprueba que se puede corregir y reúne los datos reutilizables (sin escribir nada). */
export async function checkCorrection(supabase: DB, userId: string, analysisId: string, want: Partial<Changes>): Promise<CorrectionCheck> {
  if (want.stroke !== undefined && !(STROKES as readonly string[]).includes(want.stroke)) return { ok: false, error: "invalid_stroke" };
  if (want.laterality !== undefined && want.laterality !== null && want.laterality !== "right" && want.laterality !== "left") return { ok: false, error: "invalid_value" };
  if (want.perspectiveDeg !== undefined && want.perspectiveDeg !== null && !(PERSPECTIVES as readonly number[]).includes(want.perspectiveDeg)) return { ok: false, error: "invalid_value" };
  const { data: a } = await supabase.from("vision_analyses").select("*").eq("id", analysisId).maybeSingle();
  if (!a || a.user_id !== userId) return { ok: false, error: "not_found" };
  if (a.superseded_by) return { ok: false, error: "already_corrected", newId: a.superseded_by as string };
  const { data: v } = await supabase.from("vision_videos").select("*").eq("id", a.video_id).maybeSingle();
  if (!v) return { ok: false, error: "not_found" };
  const asLat = (x: unknown) => (x === "right" || x === "left" ? x : null);
  const asDeg = (x: unknown) => ((PERSPECTIVES as readonly number[]).includes(Number(x)) && x !== null ? (Number(x) as Changes["perspectiveDeg"]) : null);
  // Con qué se evaluó este análisis (sus datos propios o, si no tiene, los del vídeo)
  const before: Changes = {
    stroke: (a.stroke as string | null) ?? (v.stroke as string),
    laterality: asLat(a.laterality ?? v.laterality),
    perspectiveDeg: asDeg(a.perspective_deg ?? v.perspective_deg),
  };
  const after: Changes = {
    stroke: want.stroke ?? before.stroke,
    laterality: want.laterality !== undefined ? want.laterality : before.laterality,
    perspectiveDeg: want.perspectiveDeg !== undefined ? want.perspectiveDeg : before.perspectiveDeg,
  };
  const changed = (Object.keys(after) as (keyof Changes)[]).filter((k) => after[k] !== before[k]);
  const stroke = after.stroke;
  if (!a.keyframes_path) return { ok: false, error: "no_frames" };
  // Un trabajo en marcha del análisis original: primero se recoge lo que OpenAI ya tenga terminado
  // (ya está pagado; recogerlo no cuesta nada). Si sigue trabajando, se espera a que termine.
  let { data: job } = await supabase.from("vision_ai_jobs").select("status, payload").eq("analysis_id", analysisId).maybeSingle();
  if (job && (job.status === "running" || job.status === "finishing")) {
    await pollJob(supabase, userId, analysisId).catch(() => null);
    ({ data: job } = await supabase.from("vision_ai_jobs").select("status, payload").eq("analysis_id", analysisId).maybeSingle());
    if (job && (job.status === "running" || job.status === "finishing")) return { ok: false, error: "busy" };
  }
  // Mediciones corporales del análisis original (salen del esqueleto; las «ai_» eran de la IA anterior).
  // Si su evaluación no llegó a guardarse, siguen en su trabajo.
  const { data: m } = await supabase.from("vision_metrics").select("code, value, unit, kind, confidence, frames, note").eq("analysis_id", analysisId);
  const fromJob = (job?.payload ?? null) as Pick<AnalysisPayload, "evaluationMetrics" | "metrics"> | null;
  const saved = (m ?? []) as AnalysisPayload["metrics"];
  const metrics = (saved.length ? saved : (fromJob?.evaluationMetrics ?? fromJob?.metrics ?? [])).filter((x) => x && !x.code.startsWith("ai_"));
  const lat = after.laterality;
  const payload: AnalysisPayload = {
    video: {
      kind: v.kind,
      cameraView: v.camera_view,
      title: v.title ?? "",
      durationSeconds: Number(v.duration_seconds) || 0,
      width: v.width,
      height: v.height,
      consentOthers: v.consent_others,
      consentTraining: false, // no se crea otra muestra de entrenamiento con la misma toma
      storagePath: v.storage_path,
      videoId: v.id,
      stroke,
      strokeSource: changed.includes("stroke") ? "corrected" : (v.stroke_source ?? "user"),
      strokeConfidence: null,
      laterality: lat,
      perspectiveDeg: after.perspectiveDeg,
      cameraSide: v.camera_side,
      strokeCheck: changed.includes("stroke") ? null : (v.stroke_check ?? null), // si cambia el golpe, la comprobación anterior no vale
      takeGroup: v.take_group,
      primary: true,
      inGlobal: Boolean(v.in_global),
    },
    pose3d: a.pose3d as number[][] | null,
    impactFramePath: a.impact_frame_path as string | null,
    keyframesPath: a.keyframes_path,
    evaluationMetrics: metrics,
    timeline: a.timeline as AnalysisPayload["timeline"],
    hits: a.hits as number | null,
    contactT: a.contact_t === null ? null : Number(a.contact_t),
    // Brazo de golpeo: la mano dominante (derecha y revés de volea se golpean con ella)
    contactArm: lat,
    framesAnalyzed: a.frames_analyzed as number,
    framesWithPlayer: a.frames_with_player as number,
    quality: (a.quality ?? {}) as Record<string, unknown>,
    calibration: a.calibration,
    pose: null, // se lee del análisis al terminar (no se duplica en el trabajo)
    metrics,
    algorithmVersion: String(a.algorithm_version ?? ""),
  };
  return { ok: true, source: { analysis: a as Source["analysis"], video: v as Source["video"], payload }, before, after, changed };
}

/**
 * Coste estimado de la nueva evaluación (no se envía nada): la MISMA petición que se enviaría.
 * Máximo = sin caché (el bloque fijo se escribe en caché); probable = leyendo el bloque fijo de la
 * caché. La salida es la media medida en evaluaciones reales de la misma versión.
 */
export async function estimateCorrection(supabase: DB, userId: string, analysisId: string, want: Partial<Changes>) {
  const check = await checkCorrection(supabase, userId, analysisId, want);
  if (!check.ok) return check;
  const built = await jobRequest(supabase, userId, analysisId, check.source.payload, check.after);
  if (!built) return { ok: false as const, error: "no_frames" as const };
  const model = aiConfig()?.model ?? "gpt-6.3-astra";
  const sizes = await storedSheetSizes(supabase, built.keyframesPath);
  const fixed = textTokens(built.req.system) + textTokens(built.req.stroke);
  const c = built.req.content;
  const varText = typeof c === "string" ? c : c.map((x) => (x.type === "text" ? x.text : "")).join("\n");
  const variable = textTokens(varText) + 300 + sizes.reduce((a, s) => a + imageTokens(s.w, s.h), 0);
  // Salida medida en producción (17-12-2026): V2 4.481 tokens, V1 5.749
  const { data: past } = await supabase.from("ai_calls").select("output_tokens, request").eq("task", "vision_review").eq("status", "ok").order("created_at", { ascending: false }).limit(20);
  const outs = ((past ?? []) as { output_tokens: number; request: { version?: string } | null }[]).filter((r) => (r.request?.version ?? "v1") === built.version).map((r) => r.output_tokens);
  const out = outs.length ? Math.round(outs.reduce((x, y) => x + y, 0) / outs.length) : built.version === "v2" ? 4481 : 5749;
  const price = priceOf(model);
  const max = (fixed * price.write + variable * price.input + out * price.output) / 1_000_000;
  const probable = (fixed * price.cached + variable * price.input + out * price.output) / 1_000_000;
  return {
    ok: true as const,
    staff: built.staff,
    version: built.version,
    model,
    before: check.before,
    after: check.after,
    changed: check.changed,
    tokens: { fixed, variable, output: out, measured: outs.length },
    max: Math.round(max * 10000) / 10000,
    probable: Math.round(probable * 10000) / 10000,
    reused: { frames: sizes.length, metrics: check.source.payload.metrics.length, pose: Boolean(check.source.analysis.pose), contact: check.source.payload.contactT !== null },
  };
}

/**
 * Aplica la corrección y lanza la nueva evaluación (ESTA es la petición de pago: solo tras la
 * confirmación). Idempotente: una segunda pulsación devuelve el análisis ya creado.
 */
export async function applyCorrection(supabase: DB, userId: string, analysisId: string, want: Partial<Changes>): Promise<{ ok: true; analysisId: string; job: JobView } | { ok: false; error: string; newId?: string }> {
  const check = await checkCorrection(supabase, userId, analysisId, want);
  if (!check.ok) return check.error === "already_corrected" && check.newId ? { ok: true, analysisId: check.newId, job: await startJob(supabase, userId, check.newId) } : check;
  const { analysis: a, video: v, payload } = check.source;
  const { before, after, changed } = check;
  // 1) Análisis nuevo con los MISMOS datos (esqueleto, impacto, fotogramas) y el golpe corregido
  const { data: created, error } = await supabase
    .from("vision_analyses")
    .insert({
      video_id: a.video_id,
      user_id: userId,
      model: a.model,
      model_version: a.model_version,
      algorithm_version: a.algorithm_version,
      frames_analyzed: a.frames_analyzed,
      frames_with_player: a.frames_with_player,
      quality: a.quality,
      calibration: a.calibration,
      pose: a.pose,
      pose3d: a.pose3d,
      timeline: a.timeline,
      hits: a.hits,
      impact_frame_path: a.impact_frame_path,
      contact_t: a.contact_t,
      keyframes_path: a.keyframes_path,
      stroke: after.stroke,
      laterality: after.laterality,
      perspective_deg: after.perspectiveDeg,
      reused_from: a.id,
    })
    .select("id")
    .single();
  if (error || !created) {
    // Otra pulsación ya lo creó (índice único de reused_from)
    const { data: again } = await supabase.from("vision_analyses").select("id").eq("reused_from", a.id).maybeSingle();
    if (again) return { ok: true, analysisId: again.id as string, job: await startJob(supabase, userId, again.id as string) };
    return { ok: false, error: "generic" };
  }
  const newId = created.id as string;
  // 2) El anterior se anota (con qué datos se evaluó y quién lo sustituye); su evaluación no cambia
  await supabase.from("vision_analyses").update({ stroke: before.stroke, laterality: before.laterality, perspective_deg: before.perspectiveDeg, superseded_by: newId }).eq("id", a.id);
  // 3) Si se corrigió algo, el vídeo pasa a tener los datos corregidos (guardando los originales)
  if (changed.length) {
    await supabase
      .from("vision_videos")
      .update({
        stroke: after.stroke,
        laterality: after.laterality,
        perspective_deg: after.perspectiveDeg,
        ...(changed.includes("stroke") ? { stroke_source: "corrected" } : {}),
        stroke_check: { corrected: changed, before, after, corrected_at: new Date().toISOString(), analysis_before: a.id, analysis_after: newId },
      })
      .eq("id", v.id);
  }
  // 4) Trabajo de evaluación y su lanzamiento (petición a OpenAI)
  const { error: jErr } = await supabase.from("vision_ai_jobs").insert({ analysis_id: newId, user_id: userId, status: "queued", stage: "queued", payload: { ...payload, pose: undefined }, perf: { client: { reused_from: a.id, corrected: changed, before, after } } });
  if (jErr) return { ok: false, error: "job_insert" };
  return { ok: true, analysisId: newId, job: await startJob(supabase, userId, newId) };
}

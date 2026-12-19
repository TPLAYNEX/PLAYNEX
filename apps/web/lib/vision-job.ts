import "server-only";

import { EVAL_SCHEMA_V2_ESSENTIAL, toStoredReviewEssential, type OpenAiEvalEssential, POINTS_KEYS, POINTS_MAX, EVAL_SCHEMA, EVAL_SCHEMA_V2, parseScoreBands, reportFromEval, strokeIdentity, toStoredReview, toStoredReviewV2, type Metric, type OpenAiEval, type OpenAiEvalV2 } from "@playnex/core";
import { getPlatformRole } from "./auth";
import { aiBackgroundCancel, aiBackgroundCreate, aiBackgroundDelete, aiBackgroundGet, aiConfig, costOf, logCall, MONTHLY_BUDGET_USD, withinBudget, type Usage } from "./ai-openai";
import type { createClient } from "./supabase/server";
import { activeMethodology, coachMethodology, strokeGuides } from "./vision";
import { completeAnalysis, type AnalysisPayload } from "./vision-finish";
import { buildVisionRequest, parseStoredReview } from "./vision-visual";

/**
 * Evaluación con OpenAI EN SEGUNDO PLANO, de principio a fin:
 *   start → prepara la petición (fotogramas + medidas + memoria + instrucciones completas) y la
 *           crea en OpenAI en modo background (unos segundos). Guarda el id de la respuesta.
 *   poll  → consulta a OpenAI. Cuando termina, UNA sola petición (bloqueo con «finishing») guarda
 *           la evaluación, cierra el análisis (nota = suma del servidor), escribe el informe con lo
 *           evaluado y borra la respuesta de OpenAI.
 * Un trabajo por análisis (clave única) → sin evaluaciones ni cobros duplicados.
 * Si el jugador se va, el resultado se recoge la próxima vez que abra el análisis o su historial.
 */
type DB = Awaited<ReturnType<typeof createClient>>;

export type JobStatus = "none" | "queued" | "running" | "finishing" | "completed" | "failed";
export type JobView = {
  status: JobStatus;
  stage: string | null;
  elapsedMs: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
};

type JobRow = {
  analysis_id: string;
  user_id: string;
  status: Exclude<JobStatus, "none">;
  stage: string | null;
  openai_response_id: string | null;
  attempts: number;
  error_code: string | null;
  error_message: string | null;
  payload: (Omit<AnalysisPayload, "pose"> & { _request?: Record<string, unknown>; _result?: PaidResult }) | null;
  perf: Record<string, unknown>;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
};

/**
 * Respuesta de OpenAI YA PAGADA, guardada en el trabajo antes de intentar guardar la evaluación.
 * Mientras exista, ningún reintento vuelve a llamar a OpenAI: se guarda desde aquí.
 */
type PaidResult = { json: unknown; usage: Usage | null; model: string; openai_ms: number | null; response_id: string | null; source: "openai" | "ai_calls"; at: string };

const MAX_ATTEMPTS = 3;
/** Si OpenAI no ha terminado en este tiempo, se cancela y se puede reintentar. */
const MAX_RUNNING_MS = 8 * 60 * 1000;
/** Un cierre que se quedó a medias (pestaña cerrada justo entonces) se puede retomar. */
const STALE_FINISHING_MS = 2 * 60 * 1000;

const view = (j: JobRow | null): JobView =>
  j
    ? {
        status: j.status,
        stage: j.stage,
        elapsedMs: j.started_at ? (j.completed_at ? Date.parse(j.completed_at) : Date.now()) - Date.parse(j.started_at) : null,
        errorCode: j.error_code,
        errorMessage: j.error_message,
        attempts: j.attempts,
      }
    : { status: "none", stage: null, elapsedMs: null, errorCode: null, errorMessage: null, attempts: 0 };

async function load(supabase: DB, analysisId: string): Promise<JobRow | null> {
  const { data } = await supabase.from("vision_ai_jobs").select("*").eq("analysis_id", analysisId).maybeSingle();
  return (data as JobRow | null) ?? null;
}

async function patch(supabase: DB, analysisId: string, row: Partial<JobRow>, onlyIf?: JobRow["status"][]): Promise<JobRow | null> {
  let q = supabase.from("vision_ai_jobs").update(row).eq("analysis_id", analysisId);
  if (onlyIf) q = q.in("status", onlyIf);
  const { data } = await q.select("*");
  return ((data ?? [])[0] as JobRow | undefined) ?? null;
}

async function fail(supabase: DB, j: JobRow, code: string, message: string, extra: Record<string, unknown> = {}) {
  await patch(supabase, j.analysis_id, {
    status: "failed",
    stage: "failed",
    error_code: code.slice(0, 60),
    error_message: message.slice(0, 1000),
    perf: { ...j.perf, server: { ...((j.perf.server as object) ?? {}), ...extra } },
  });
}

/** Lanza la evaluación (o no hace nada si ya está en marcha o terminada). */
/**
 * Petición de evaluación de un análisis (sin enviarla). La usan el trabajo y el cálculo del coste
 * de una nueva evaluación, para que lo estimado sea exactamente lo que se enviaría.
 * Golpe evaluado: el del análisis (si se corrigió) o el del vídeo.
 */
export async function jobRequest(
  supabase: DB,
  userId: string,
  analysisId: string,
  p: Pick<AnalysisPayload, "evaluationMetrics" | "metrics">,
  override?: { stroke?: string; laterality?: "right" | "left" | null; perspectiveDeg?: number | null },
) {
  const { data: analysis } = await supabase
    .from("vision_analyses")
    .select("keyframes_path, stroke, laterality, perspective_deg, vision_videos(stroke, camera_view, laterality, perspective_deg)")
    .eq("id", analysisId)
    .maybeSingle();
  const vid = (analysis?.vision_videos ?? null) as unknown as { stroke: string | null; camera_view: string | null; laterality: "right" | "left" | null; perspective_deg: number | null } | null;
  const stroke = override?.stroke ?? (analysis?.stroke as string | null) ?? vid?.stroke ?? "";
  // Mano y perspectiva: las corregidas, las del análisis o las del vídeo
  const laterality = override && "laterality" in override ? (override.laterality ?? null) : ((analysis?.laterality as "right" | "left" | null) ?? vid?.laterality ?? null);
  const perspectiveDeg = override && "perspectiveDeg" in override ? (override.perspectiveDeg ?? null) : ((analysis?.perspective_deg as number | null) ?? vid?.perspective_deg ?? null);
  if (!analysis?.keyframes_path) return null;
  const metrics: Metric[] = (p.evaluationMetrics ?? p.metrics ?? [])
    .filter((m) => m && /^[a-z0-9_]{2,60}$/.test(m.code) && m.value !== null && Number.isFinite(Number(m.value)) && m.kind !== "not_evaluable" && !m.code.startsWith("ai_"))
    .slice(0, 80)
    .map((m) => ({ code: m.code, value: Number(m.value), unit: String(m.unit ?? "").slice(0, 10), kind: m.kind, confidence: Number(m.confidence) || 0, frames: Number(m.frames) || 0 }));
  const [guides, coach, { data: pub }, role] = await Promise.all([
    strokeGuides(supabase),
    coachMethodology(supabase, userId).catch(() => null),
    supabase.rpc("ai_public_settings"),
    getPlatformRole(supabase, userId).catch(() => null),
  ]);
  const guide = guides.find((g) => g.stroke === stroke) ?? null;
  const settings = (pub ?? {}) as { vision_eval?: { players?: string; staff?: string }; vision_score_bands?: unknown };
  const staff = Boolean(role);
  const chosen = staff ? settings.vision_eval?.staff : settings.vision_eval?.players;
  const version: "v1" | "v2" = chosen === "v2" ? "v2" : "v1";
  const req = await buildVisionRequest(supabase, {
    keyframesPath: analysis.keyframes_path as string,
    stroke,
    strokeName: guide?.name ?? stroke.replace(/_/g, " "),
    guide,
    coachText: coach?.text ?? null,
    metrics,
    perspectiveDeg,
    laterality,
    view: vid?.camera_view ?? null,
    version,
    playerCalibration: true,
    variant: version === "v2" && stroke === "volea_cortada_derecha" ? "essential" : "full",
    bands: parseScoreBands(settings.vision_score_bands),
  });
  if (!req) return null;
  return { req, version, stroke, staff, keyframesPath: analysis.keyframes_path as string };
}

export async function startJob(supabase: DB, userId: string, analysisId: string): Promise<JobView> {
  let j = await load(supabase, analysisId);
  if (!j || j.user_id !== userId) return view(j);
  if (j.status === "running" || j.status === "finishing" || j.status === "completed") return view(j);
  // RECUPERACIÓN SIN COSTE: si ya hay una respuesta pagada (en el trabajo o en el registro de
  // llamadas), se guarda esa; NUNCA se pide otra evaluación a OpenAI
  const paid = j.payload ? (j.payload._result ?? (await paidFromLog(supabase, j))) : null;
  if (paid && j.payload) {
    const resumed = await patch(
      supabase,
      analysisId,
      {
        status: "running",
        stage: "recovering",
        error_code: null,
        error_message: null,
        payload: { ...j.payload, _result: paid },
        perf: { ...j.perf, server: { ...((j.perf.server as object) ?? {}), save_attempts: 0 }, history: [...history(j), { attempt: j.attempts, status: j.status, error_code: j.error_code, error_message: j.error_message, at: new Date().toISOString(), recovered: true }] },
      },
      ["queued", "failed"],
    );
    if (!resumed) return view(await load(supabase, analysisId));
    return pollJob(supabase, userId, analysisId);
  }
  if (j.status === "failed" && j.attempts >= MAX_ATTEMPTS) return view(j);
  if (!aiConfig()) {
    await fail(supabase, j, "not_configured", "OpenAI no está configurado en el servidor");
    return view(await load(supabase, analysisId));
  }
  // Solo una petición puede pasar de «en cola/fallido» a «en marcha»
  const t0 = Date.now();
  const claimed = await patch(
    supabase,
    analysisId,
    {
      status: "running",
      stage: "memory",
      attempts: j.attempts + 1,
      error_code: null,
      error_message: null,
      started_at: new Date().toISOString(),
      completed_at: null,
      openai_response_id: null,
      // Lo que pasó en el intento anterior no se pierde (Debug Lab)
      perf: j.attempts ? { ...j.perf, history: [...history(j), { attempt: j.attempts, status: j.status, error_code: j.error_code, error_message: j.error_message, server: j.perf.server ?? null, at: new Date().toISOString() }] } : j.perf,
    },
    ["queued", "failed"],
  );
  if (!claimed) return view(await load(supabase, analysisId));
  j = claimed;

  const log = { supabase, userId, task: "vision_review", analysisId };
  if (!(await withinBudget(log))) {
    await logCall(log, { model: aiConfig()!.model, status: "budget", error: `presupuesto mensual de ${MONTHLY_BUDGET_USD} USD alcanzado`, images: 0, latency: 0, request: null, response: null });
    await fail(supabase, j, "budget", `Se ha alcanzado el presupuesto mensual de IA (${MONTHLY_BUDGET_USD} USD).`);
    return view(await load(supabase, analysisId));
  }

  const p = j.payload;
  const built = p ? await jobRequest(supabase, userId, analysisId, p) : null;
  if (!built || !p) {
    await fail(supabase, j, "no_frames", "No se encuentran los fotogramas del vídeo. Vuelve a analizar el golpe.");
    return view(await load(supabase, analysisId));
  }
  const { req, version } = built;
  const prepMs = Date.now() - t0;
  const t1 = Date.now();
  const created = await aiBackgroundCreate({
    system: req.system,
    stroke: req.stroke,
    content: req.content,
    maxTokens: 16000,
    effort: "low",
    schema: req.debug.variant === "essential" ? { name: "gnohub_volley_essential", schema: EVAL_SCHEMA_V2_ESSENTIAL } : version === "v2" ? { name: "gnohub_stroke_evaluation_v2", schema: EVAL_SCHEMA_V2 } : { name: "gnohub_stroke_evaluation", schema: EVAL_SCHEMA },
    cacheKey: `gnohub-vision-review-${version}`,
  });
  const createMs = Date.now() - t1;
  const server = { version, memory_ms: req.memoryMs, prepare_ms: prepMs, create_ms: createMs, sheets: req.frames, request_bytes: JSON.stringify(req.content).length + req.system.length + req.stroke.length, cache_mode: created.ok ? created.cacheMode : null };
  if (!created.ok) {
    await logCall(log, {
      model: aiConfig()!.model,
      status: "error",
      error: `${created.status} ${created.code}: ${created.message}`,
      images: req.frames,
      latency: createMs,
      request: { ...req.debug, request_id: created.requestId },
      response: null,
    });
    await fail(supabase, j, created.status === 429 ? "rate_limited" : created.status === 401 || created.status === 403 ? "auth" : `openai_${created.status || "network"}`, created.message, { ...server, request_id: created.requestId });
    return view(await load(supabase, analysisId));
  }
  await patch(supabase, analysisId, {
    stage: "generating",
    openai_response_id: created.id,
    payload: { ...p, _request: { ...req.debug, request_id: created.requestId } },
    perf: { ...j.perf, server: server },
  });
  return view(await load(supabase, analysisId));
}

/** Historial de intentos guardado en perf. */
const history = (j: JobRow) => (Array.isArray(j.perf.history) ? (j.perf.history as unknown[]) : []);

/**
 * Respuesta ya pagada de este análisis en el registro de llamadas (análisis anteriores a esta
 * corrección). Solo la ve el equipo (RLS de ai_calls); para el resto devuelve null.
 */
async function paidFromLog(supabase: DB, j: JobRow): Promise<PaidResult | null> {
  const { count } = await supabase.from("vision_evaluations").select("id", { count: "exact", head: true }).eq("analysis_id", j.analysis_id);
  if (count) return null;
  const { data } = await supabase
    .from("ai_calls")
    .select("model, response, input_tokens, cached_tokens, output_tokens, reasoning_tokens, latency_ms, created_at")
    .eq("analysis_id", j.analysis_id)
    .eq("task", "vision_review")
    .eq("status", "ok")
    .not("response", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.response || typeof data.response !== "object" || !("points" in (data.response as object))) return null;
  return {
    json: data.response,
    usage: { input_tokens: data.input_tokens, output_tokens: data.output_tokens, input_tokens_details: { cached_tokens: data.cached_tokens }, output_tokens_details: { reasoning_tokens: data.reasoning_tokens } },
    model: data.model,
    openai_ms: data.latency_ms,
    response_id: null,
    source: "ai_calls",
    at: data.created_at,
  };
}

/** Consulta el trabajo y, si OpenAI ha terminado, guarda el resultado (una sola vez). */
export async function pollJob(supabase: DB, userId: string, analysisId: string): Promise<JobView> {
  let j = await load(supabase, analysisId);
  if (!j || j.user_id !== userId) return view(j);
  if (j.status === "finishing" && Date.now() - Date.parse(j.updated_at) > STALE_FINISHING_MS) {
    j = (await patch(supabase, analysisId, { status: "running" }, ["finishing"])) ?? j;
  }
  if (j.status !== "running") return view(j);
  const t0 = Date.now();

  // 1) Ya hay respuesta pagada guardada: se guarda desde ella (sin OpenAI)
  if (j.payload?._result) {
    const claimed = await patch(supabase, analysisId, { status: "finishing", stage: "saving" }, ["running"]);
    if (!claimed) return view(await load(supabase, analysisId));
    return finish(supabase, userId, claimed, claimed.payload!._result!, t0);
  }
  if (!j.openai_response_id) return view(j);

  // 2) Se consulta a OpenAI
  const st = await aiBackgroundGet(j.openai_response_id);
  if (st.state === "pending") {
    if (j.started_at && Date.now() - Date.parse(j.started_at) > MAX_RUNNING_MS) {
      await aiBackgroundCancel(j.openai_response_id);
      await fail(supabase, j, "timeout", "OpenAI no ha terminado en 8 minutos. Puedes reintentarlo.");
      return view(await load(supabase, analysisId));
    }
    return view(j);
  }
  const log = { supabase, userId, task: "vision_review", analysisId };
  const request = j.payload?._request ?? null;
  const model = aiConfig()?.model ?? "";
  if (st.state === "failed") {
    await logCall(log, { model, status: "error", error: `${st.httpStatus} ${st.code}: ${st.message}`, usage: st.usage, images: Number((j.perf.server as { sheets?: number } | undefined)?.sheets ?? 0), latency: j.started_at ? Date.now() - Date.parse(j.started_at) : 0, request, response: null });
    await fail(supabase, j, st.code, st.message);
    await aiBackgroundDelete(j.openai_response_id);
    return view(await load(supabase, analysisId));
  }

  // 3) Terminado en OpenAI: solo UNA petición lo recoge. En el MISMO cambio de estado se guarda la
  //    respuesta pagada en el trabajo: desde aquí, ningún fallo obliga a pagar otra vez.
  const openaiMs = st.createdAt && st.completedAt ? (st.completedAt - st.createdAt) * 1000 : j.started_at ? Date.now() - Date.parse(j.started_at) : null;
  const paid: PaidResult = { json: st.json, usage: st.usage, model: st.model, openai_ms: openaiMs, response_id: j.openai_response_id, source: "openai", at: new Date().toISOString() };
  const claimed = await patch(supabase, analysisId, { status: "finishing", stage: "saving", payload: { ...j.payload!, _result: paid } }, ["running"]);
  if (!claimed) return view(await load(supabase, analysisId));
  // Se registra (y se cuenta su coste) una sola vez: solo quien ha recogido la respuesta
  await logCall(log, { model: st.model, status: "ok", usage: st.usage, images: Number((claimed.perf.server as { sheets?: number } | undefined)?.sheets ?? 0), latency: openaiMs ?? 0, request, response: st.json });
  return finish(supabase, userId, claimed, paid, t0);
}

/** Guarda la evaluación desde una respuesta YA PAGADA (idempotente: se puede repetir sin duplicar). */
async function finish(supabase: DB, userId: string, j: JobRow, paid: PaidResult, t0: number): Promise<JobView> {
  const analysisId = j.analysis_id;
  const request = j.payload?._request ?? null;
  const saveAttempts = Number((j.perf.server as { save_attempts?: number } | undefined)?.save_attempts ?? 0);
  try {
    const tVal = Date.now();
    // V2 por la versión pedida o, si no consta, por su forma (solo la V2 tiene «card»)
    const v2 = (request as { version?: string } | null)?.version === "v2" || (paid.json as { card?: unknown } | null)?.card !== undefined;
    // Identificación del golpe (seleccionado ≠ visto): se guarda para avisar ANTES de la nota
    const { data: analysis } = await supabase.from("vision_analyses").select("pose, stroke, laterality, vision_videos(stroke, laterality)").eq("id", analysisId).maybeSingle();
    const vid = (analysis?.vision_videos ?? null) as unknown as { stroke: string | null; laterality: "right" | "left" | null } | null;
    const stroke = (analysis?.stroke as string | null) ?? vid?.stroke ?? "";
    const review = structuredClone(paid.json) as OpenAiEval | OpenAiEvalV2;
    calibrateVolley(review, stroke);
    const compact = v2 && (request as { variant?: string } | null)?.variant === "essential";
    const base = compact ? toStoredReviewEssential(review as unknown as OpenAiEvalEssential) : v2 ? toStoredReviewV2(review as OpenAiEvalV2) : toStoredReview(review as OpenAiEval);
    const identification = strokeIdentity({
      selected: stroke || null,
      laterality: (analysis?.laterality as "right" | "left" | null) ?? vid?.laterality ?? null,
      review: paid.json as Parameters<typeof strokeIdentity>[0]["review"],
      profile: (request as { memory?: { profile?: string | null } } | null)?.memory?.profile ?? null,
    });
    const stored = { ...base, identification };
    const validateMs = Date.now() - tVal;
    const tSave = Date.now();
    const content = JSON.stringify(stored);
    const { data: existing } = await supabase.from("ai_analysis_reviews").select("analysis_id").eq("analysis_id", analysisId).eq("kind", "visual").maybeSingle();
    if (!existing) {
      const { error } = await supabase.from("ai_analysis_reviews").insert({ analysis_id: analysisId, kind: "visual", content, model: paid.model });
      if (error) throw new Error(`review_insert (${content.length} caracteres): ${error.message}`);
    }
    // Cierre del análisis con la evaluación guardada (nota = suma del servidor de los 6 apartados)
    const methodology = await activeMethodology(supabase);
    if (!methodology || !j.payload) throw new Error("no_methodology_or_payload");
    const { count } = await supabase.from("vision_evaluations").select("id", { count: "exact", head: true }).eq("analysis_id", analysisId);
    if (!count) {
      const { visual, gno, points } = parseStoredReview(content);
      const payload = { ...j.payload } as Record<string, unknown>;
      delete payload._request;
      delete payload._result;
      const res = await completeAnalysis(supabase, userId, { ...(payload as unknown as AnalysisPayload), pose: analysis?.pose ?? null }, analysisId, stroke, methodology, visual, gno, points);
      if (res.error) throw new Error(`complete: ${res.error}`);
    }
    // Informe del análisis escrito con lo evaluado (sin otra llamada de pago)
    await supabase.from("ai_analysis_reviews").delete().eq("analysis_id", analysisId).eq("kind", "complement");
    await supabase.from("ai_analysis_reviews").insert({ analysis_id: analysisId, kind: "complement", content: reportFromEval(stored as Parameters<typeof reportFromEval>[0]), model: "gnohub-report" });
    const saveMs = Date.now() - tSave;
    if (paid.response_id) await aiBackgroundDelete(paid.response_id);
    const usage = paid.usage;
    await patch(supabase, analysisId, {
      status: "completed",
      stage: "done",
      completed_at: new Date().toISOString(),
      payload: null,
      perf: {
        ...j.perf,
        server: {
          ...((j.perf.server as object) ?? {}),
          openai_ms: paid.openai_ms,
          validate_ms: validateMs,
          collect_ms: Date.now() - t0 - saveMs,
          save_ms: saveMs,
          total_ms: j.started_at ? Date.now() - Date.parse(j.started_at) : null,
          tokens: { input: usage?.input_tokens ?? 0, cached: usage?.input_tokens_details?.cached_tokens ?? 0, cache_write: usage?.input_tokens_details?.cache_write_tokens ?? 0, output: usage?.output_tokens ?? 0, reasoning: usage?.output_tokens_details?.reasoning_tokens ?? 0 },
          cost_usd: Math.round(costOf(paid.model, usage) * 1e6) / 1e6,
          result_source: paid.source,
          calls: 1,
        },
      },
    });
  } catch (e) {
    console.error("vision_job_finish", analysisId, String(e).slice(0, 300));
    // La respuesta pagada sigue guardada en el trabajo: se reintenta el guardado SIN volver a pagar
    const server = { ...((j.perf.server as object) ?? {}), save_attempts: saveAttempts + 1, last_error: String(e).slice(0, 300) };
    if (saveAttempts + 1 < MAX_ATTEMPTS) {
      await patch(supabase, analysisId, { status: "running", stage: "save_retry", perf: { ...j.perf, server } });
    } else {
      // Fallido, pero CON la respuesta pagada: «Reintentar» la guarda sin coste
      await patch(supabase, analysisId, { status: "failed", stage: "failed", error_code: "save_failed", error_message: "La evaluación ya está hecha y pagada, pero no se ha podido guardar. «Reintentar» la guarda sin volver a pagar.", perf: { ...j.perf, server } });
    }
  }
  return view(await load(supabase, analysisId));
}

// Aplicar antes de calcular totales e informe. Nunca depende del jugador ni del vídeo.
function calibrateVolley(review: OpenAiEval | OpenAiEvalV2, stroke: string) {
  if (stroke !== "volea_cortada_derecha") return;
  for (const key of POINTS_KEYS) {
    const section = review.points[key];
    if (!section || section.points === null) continue;
    const ceiling = POINTS_MAX[key] * 0.7;
    if (section.points <= ceiling) continue;
    const moments = new Set<number>();
    const observations = new Set<string>();
    for (const item of section.evidence ?? []) {
      const phrase = item.observation.toLowerCase().replace(/[^a-záéíóúüñ]+/g, " ").trim();
      if (!phrase || item.t === null || !Number.isFinite(item.t) ||
          ("basis" in item && item.basis === "inferred")) continue;
      moments.add(Math.round(item.t * 1000));
      observations.add(phrase);
    }
    const positives = "positives" in section ? section.positives : undefined;
    if (moments.size >= 2 && observations.size >= 2 &&
        (positives === undefined || (Array.isArray(positives) && positives.some((x: string) => x.trim())))) continue;
    section.points = Math.round(ceiling * 10) / 10;
    section.justification += " Nivel superior a 7 sin respaldo suficiente en la evidencia registrada.";
  }
}

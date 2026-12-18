/**
 * GNOHUB V3 · evaluación real con recortes del vídeo original (laboratorio, prueba ciega).
 *   POST {analysisId, confirmed:true, crops:[{role, tObtained, adjusted, dataUrl}]}
 *
 * BLOQUEADA POR DEFECTO. Todo se valida en el SERVIDOR, en este orden, antes de gastar nada:
 *  1. Interruptor del servidor (variable de entorno) activado; si no → 403 paid_disabled.
 *  2. Solo super_admin y confirmación expresa.
 *  3. Privacidad: vídeo propio o con consentimiento del jugador.
 *  4. Imágenes: el plan se recalcula en el servidor con el esqueleto guardado; cada recorte debe ser
 *     un JPEG del tamaño EXACTO planificado (nunca ampliado), con su fotograma real a ≤ 42 ms del
 *     pedido y, en su serie, distinto (huella) y posterior al anterior. Debe estar el del impacto.
 *  5. Autorización explícita de UN SOLO USO para ESTE análisis (de un super_admin, vigente, tope ≤ 0,19; las antiguas de 0,172 no se amplían).
 *  6. Coste: recuento del proveedor y peor caso de todas las fases ≤ tope y ≤ presupuesto restante.
 *  7. Se consume la autorización de forma atómica y entonces se llama. Sin reintentos (ni gratuitos).
 * El evaluador no recibe notas de referencia ni otras valoraciones: solo imágenes, su índice con
 * tiempos reales, la escala y su propia observación. No toca V2 ni las evaluaciones de jugadores.
 */
import { FRAME_RULES, seriesOf } from "./frame-resolve";
import type { ImagePlan, PlannedImage } from "./image-plan";
import { rubricFor, rubricText } from "./rubric-volea";
import { sideOfStroke } from "./stroke-identity";
import { jpegSize, toBase64, validateSheets, type StoredSheet } from "./sheets-plan";
import { decompressPose } from "./strokes";
import { openaiV3Evaluator, V3_TRIAL_CAP_USD, type V3Authorization, type V3Transport } from "./v3-openai";
import { cropPlan, type CropPlan } from "./v3-originals";
import { fingerprint, memoryStore, runV3, V3_OBSERVE_PROMPT, V3_PIPELINE_VERSION, V3_PROMPT_VERSION, type V3Input, type V3Result } from "./v3-pipeline";

/** Marca de las pruebas cuyo coste ya aplica la tarifa de escritura en caché. */
export const V3_COST_MODEL = "cache-write-aware-1";
/** Topes autorizados por José (18-12-2026): por golpe ACUMULADO (incluye intentos anteriores) y conjunto del laboratorio V3. */
export const V3_STROKE_CUMULATIVE_CAP_USD = 0.3;
export const V3_LAB_JOINT_CAP_USD = 0.6;

export type SolAnalysis = {
  id: string;
  stroke: string;
  laterality: "right" | "left" | null;
  perspectiveDeg: number | null;
  contactT: number | null;
  pose: unknown;
  video: { w: number; h: number; duration: number };
  sheets: StoredSheet[];
  ownerId: string;
  consentTraining: boolean;
};
export type SolAuthorization = V3Authorization & { id: string; analysisId: string };
export type SolRunDeps = {
  /** Interruptor del servidor (variable de entorno). Por defecto false: no se llama a nadie. */
  paidExecutionEnabled: boolean;
  caller(): Promise<{ userId: string; superAdmin: boolean } | null>;
  loadAnalysis(id: string): Promise<SolAnalysis | null>;
  /** Autorización vigente y SIN USAR para este análisis (solo lectura). */
  peekAuthorization(analysisId: string): Promise<SolAuthorization | null>;
  /** Consume de forma ATÓMICA esa autorización y crea la fila de la prueba; null si ya no está disponible. */
  consumeAuthorization(authorizationId: string, analysisId: string, plannedWorstUsd: number): Promise<{ runId: string } | null>;
  finishRun(runId: string, patch: { status: "completed" | "failed"; costUsd: number; result: unknown; error: string | null }): Promise<void>;
  /** Presupuesto restante (mensual y de laboratorio, el menor). */
  budgetRemainingUsd(): Promise<number>;
  /**
   * Gasto YA hecho en intentos anteriores de este golpe (prudente: pruebas en curso por su peor caso y
   * las contadas con el cálculo anterior, que no aplicaba la tarifa de escritura en caché, × 1,25).
   */
  previousSpentUsd(analysisId: string): Promise<number>;
  /** Gasto de TODAS las pruebas V3 (mismo criterio prudente) para el tope conjunto. */
  labTotalSpentUsd(): Promise<number>;
  /** Observación ya pagada en un intento anterior con la MISMA clave (entradas y versiones idénticas). */
  previousObservation(analysisId: string, key: string): Promise<string | null>;
  transport(): V3Transport | null;
  now(): Date;
};
export type ProvidedCrop = { role: string; tObtained: number; adjusted?: boolean; dataUrl: string };
type Out = { status: number; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CROP_BYTES = 700_000;
const PREFIX = "data:image/jpeg;base64,";

function fromBase64(b64: string): Uint8Array | null {
  try {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
/** Huella de los bytes (FNV-1a 32 bits ×2): detecta imágenes idénticas sin guardarlas. */
export function bytesHash(b: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i]!, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b[i]!, 0x811c9dc5) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0") + b.length.toString(16);
}

export type CropCheck = { ok: boolean; issues: string[]; accepted: { target: CropPlan["targets"][number]; bytes: Uint8Array; tObtained: number; hash: string; adjusted: boolean }[]; excluded: string[] };

/** Validación en servidor de los recortes enviados por el navegador frente al plan recalculado. */
export function validateProvidedCrops(plan: CropPlan, raw: unknown): CropCheck {
  const issues: string[] = [];
  const accepted: CropCheck["accepted"] = [];
  const list = Array.isArray(raw) ? (raw as ProvidedCrop[]) : [];
  if (!list.length || list.length > plan.targets.length) issues.push(`número de recortes no válido (${list.length})`);
  const seen = new Set<string>();
  for (const c of list) {
    const target = plan.targets.find((t) => t.role === c?.role);
    if (!target) {
      issues.push(`recorte desconocido: ${String(c?.role).slice(0, 40)}`);
      continue;
    }
    if (seen.has(target.role)) {
      issues.push(`${target.role}: repetido`);
      continue;
    }
    seen.add(target.role);
    if (typeof c.dataUrl !== "string" || !c.dataUrl.startsWith(PREFIX)) {
      issues.push(`${target.role}: no es JPEG`);
      continue;
    }
    const bytes = fromBase64(c.dataUrl.slice(PREFIX.length));
    if (!bytes || bytes.length > MAX_CROP_BYTES) {
      issues.push(`${target.role}: imagen ilegible o demasiado grande`);
      continue;
    }
    const size = jpegSize(bytes);
    if (!size || size.w !== target.outW || size.h !== target.outH) {
      issues.push(`${target.role}: ${size ? `${size.w}×${size.h}` : "sin tamaño"} ≠ ${target.outW}×${target.outH} planificado`);
      continue;
    }
    const t = Number(c.tObtained);
    if (!Number.isFinite(t) || Math.abs(t - target.tAbs) > FRAME_RULES.maxDevS + 1e-9) {
      issues.push(`${target.role}: fotograma real a más de ${Math.round(FRAME_RULES.maxDevS * 1000)} ms del pedido`);
      continue;
    }
    accepted.push({ target, bytes, tObtained: t, hash: bytesHash(bytes), adjusted: c.adjusted === true });
  }
  // En cada serie: tiempos reales estrictamente crecientes (en el orden de los pedidos) e imágenes distintas
  for (const series of ["player", "zoom"]) {
    const s = accepted.filter((a) => seriesOf(a.target.role) === series).sort((a, b) => a.target.tAbs - b.target.tAbs);
    for (let i = 1; i < s.length; i++) {
      if (!(s[i]!.tObtained > s[i - 1]!.tObtained + FRAME_RULES.sameTimeS)) issues.push(`${s[i]!.target.role}: no es posterior a ${s[i - 1]!.target.role} (fotograma repetido o desordenado)`);
      if (s.slice(0, i).some((p) => p.hash === s[i]!.hash)) issues.push(`${s[i]!.target.role}: imagen idéntica a otra de su serie`);
    }
  }
  if (!accepted.some((a) => a.target.role === "impacto")) issues.push("falta el recorte del impacto");
  const excluded = plan.targets.filter((t) => !accepted.some((a) => a.target === t)).map((t) => t.role);
  return { ok: issues.length === 0, issues, accepted, excluded };
}

const rel = (s: number) => `${s >= 0 ? "+" : "−"}${Math.abs(s).toFixed(3).replace(".", ",")} s`;

/** Resultado guardable: sin imágenes ni textos largos del modelo. */
function storable(r: V3Result) {
  if (r.status === "blocked") return { status: r.status, reason: r.reason, detail: r.detail };
  // La evidencia por criterio se guarda (sin imágenes) para poder recalcular con reglas nuevas sin inventar
  const evidence = r.evidence ? { rubric: r.versions.rubric, rules: r.versions.rules ?? null, sections: r.evidence.map((x) => ({ key: x.key, criteria: x.criteria.map((c) => ({ id: c.id, key: c.key, dynamic: c.dynamic, level: c.level, status: c.status, clarity: c.clarity, frames: c.frames, sequence: c.sequence, phaseCovered: c.phaseCovered, positives: c.positives.slice(0, 5), levelEvidence: (c.levelEvidence ?? []).slice(0, 4), missingForNext: c.missingForNext.slice(0, 200), deficiencies: c.deficiencies.slice(0, 5), reason: c.reason ?? null })) })) } : null;
  return { status: r.status, versions: r.versions, images: r.images, calls: r.calls, costUsd: r.costUsd, score: r.score, coherence: r.coherence, reviews: r.reviews, qc: r.qc, evidence, levelTrace: r.levelTrace ?? [], error: r.error ?? null };
}

export async function handleV3SolRun(raw: unknown, deps: SolRunDeps): Promise<Out> {
  const who = await deps.caller();
  if (!who) return { status: 401, body: { error: "unauthorized" } };
  if (deps.paidExecutionEnabled !== true) return { status: 403, body: { error: "paid_disabled" } };
  if (!who.superAdmin) return { status: 403, body: { error: "forbidden" } };
  const b = (raw ?? {}) as { analysisId?: unknown; confirmed?: unknown; crops?: unknown };
  if (typeof b.analysisId !== "string" || !UUID.test(b.analysisId)) return { status: 400, body: { error: "invalid" } };
  if (b.confirmed !== true) return { status: 400, body: { error: "confirm_required" } };

  const a = await deps.loadAnalysis(b.analysisId);
  if (!a) return { status: 404, body: { error: "not_found" } };
  if (a.ownerId !== who.userId && !a.consentTraining) return { status: 403, body: { error: "no_consent" } };
  const rubric = rubricFor(a.stroke);
  if (!rubric || a.contactT === null) return { status: 409, body: { error: "not_evaluable", detail: !rubric ? "sin escala V3 para este golpe" : "sin instante del impacto" } };
  const sheetCheck = validateSheets(a.sheets);
  if (!sheetCheck.ok) return { status: 409, body: { error: "sheets", issues: sheetCheck.issues } };

  const hand = a.laterality === "left" ? "left" : "right";
  const plan = cropPlan({ pose: decompressPose(a.pose as { t: number; p: number[] | null }[] | null), video: a.video, impactT: a.contactT, hand, sheets: sheetCheck.sheets.map((s) => ({ w: s.w, h: s.h })) });
  const crops = validateProvidedCrops(plan, b.crops);
  if (!crops.ok) return { status: 400, body: { error: "images", issues: crops.issues.slice(0, 20) } };

  const auth = await deps.peekAuthorization(a.id);
  if (!auth || auth.analysisId !== a.id) return { status: 403, body: { error: "not_authorized" } };
  const transport = deps.transport();
  if (!transport) return { status: 409, body: { error: "no_server_key" } };

  // Plan con las imágenes ACEPTADAS y sus tiempos REALES (relativos al impacto)
  const ordered = [...crops.accepted].sort((x, y) => plan.targets.indexOf(x.target) - plan.targets.indexOf(y.target));
  const images: PlannedImage[] = ordered.map((c) => ({ role: c.target.role, t: Math.round((c.tObtained - plan.impactT) * 1000) / 1000, box: c.target.box, outW: c.target.outW, outH: c.target.outH, tokens: c.target.tokens, playerSeenPx: c.target.playerSeenPx }));
  const cropTokens = images.filter((i) => seriesOf(i.role) === "player").reduce((s, i) => s + i.tokens, 0);
  const zoomTokens = images.filter((i) => seriesOf(i.role) === "zoom").reduce((s, i) => s + i.tokens, 0);
  const providedPlan: ImagePlan = { images, overviewTokens: plan.sheetTokens, cropTokens, zoomTokens, totalTokens: plan.sheetTokens + cropTokens + zoomTokens, missing: [...plan.missing, ...crops.excluded.map((r) => `${r}: excluido (sin fotograma real válido)`)], quality: plan.quality };
  const validSheets = sheetCheck.sheets.map((s) => ({ ...s, bytes: a.sheets[s.index]!.bytes }));
  // Clave de la observación: mismas imágenes (huellas), plan, modelo y versiones; si cambia algo, no se reutiliza
  const obsKey = fingerprint({ pipeline: V3_PIPELINE_VERSION, prompt: V3_PROMPT_VERSION, model: auth.model, plan: providedPlan, crops: ordered.map((c) => c.hash), sheets: validSheets.map((s) => bytesHash(s.bytes)) });
  const alreadySpentUsd = Math.max(0, await deps.previousSpentUsd(a.id));
  const labSpentUsd = Math.max(0, await deps.labTotalSpentUsd());
  const reuseObservation = await deps.previousObservation(a.id, obsKey);
  const evaluator = openaiV3Evaluator({
    alreadySpentUsd,
    cumulativeCapUsd: V3_STROKE_CUMULATIVE_CAP_USD,
    jointRemainingUsd: V3_LAB_JOINT_CAP_USD - labSpentUsd,
    reuseObservation,
    model: auth.model,
    transport,
    authorization: auth,
    now: deps.now,
    images: {
      render: async () => ({
        sheets: validSheets.map((s, i) => ({ label: s.role === "overview" ? "hoja general del golpe" : `hoja a cámara lenta ${i}`, w: s.w, h: s.h, dataUrl: `${PREFIX}${toBase64(s.bytes)}` })),
        // Etiqueta compacta (la cabecera del índice ya dice que el tiempo es real y relativo al impacto)
        crops: ordered.map((c) => ({ label: `${c.target.role} · ${rel(c.tObtained - plan.impactT)}`, w: c.target.outW, h: c.target.outH, dataUrl: `${PREFIX}${toBase64(c.bytes)}` })),
      }),
    },
  });
  const input: V3Input = { analysisId: a.id, stroke: a.stroke, hand, perspectiveDeg: a.perspectiveDeg, videoW: a.video.w, videoH: a.video.h, duration: a.video.duration, impactT: a.contactT, pose: [], overviewSheets: sheetCheck.sheets.map((s) => ({ w: s.w, h: s.h })), model: auth.model, imageMode: "provided", providedPlan, imageHashes: ordered.map((c) => c.hash) };

  // Coste ANTES de consumir la autorización: recuento del proveedor (gratuito) con los MISMOS textos e
  // imágenes que se enviarán, y peor caso de todas las fases frente al tope y al presupuesto restante
  let worstUsd: number;
  try {
    const pf = await evaluator.preflight!({ images: providedPlan, observePrompt: V3_OBSERVE_PROMPT, rubric, rubricText: rubricText(rubric, sideOfStroke(a.stroke) ?? "forehand") });
    worstUsd = pf.worstUsd;
  } catch (e) {
    return { status: 409, body: { error: "blocked", detail: String((e as Error).message).slice(0, 300), alreadySpentUsd } };
  }
  const remaining = await deps.budgetRemainingUsd();
  if (!(remaining >= worstUsd)) return { status: 402, body: { error: "budget", remainingUsd: remaining, worstUsd } };

  const consumed = await deps.consumeAuthorization(auth.id, a.id, worstUsd);
  if (!consumed) return { status: 409, body: { error: "authorization_used" } };

  // Control ATÓMICO sin cambiar la base de datos: la ejecución ya está reservada (fila «en curso» con su peor
  // caso); se vuelven a sumar TODAS las reservas y gastos. Si dos ejecuciones coinciden, ambas se ven y se
  // cancelan sin llamar (nunca se supera un tope).
  const strokeAfter = await deps.previousSpentUsd(a.id);
  const jointAfter = await deps.labTotalSpentUsd();
  if (!(strokeAfter <= V3_STROKE_CUMULATIVE_CAP_USD + 1e-9) || !(jointAfter <= V3_LAB_JOINT_CAP_USD + 1e-9)) {
    const detail = `blocked: topes tras reservar — golpe ${Math.round(strokeAfter * 1e6) / 1e6}/${V3_STROKE_CUMULATIVE_CAP_USD}, conjunto ${Math.round(jointAfter * 1e6) / 1e6}/${V3_LAB_JOINT_CAP_USD}`;
    await deps.finishRun(consumed.runId, { status: "failed", costUsd: 0, result: { status: "blocked", costModel: V3_COST_MODEL, reason: "cap_after_reserve" }, error: detail });
    return { status: 409, body: { error: "blocked", detail } };
  }

  let result: V3Result;
  try {
    result = await runV3(input, evaluator, { store: memoryStore(), spendAllowed: true, capUsd: Math.min(V3_TRIAL_CAP_USD, auth.maxUsdPerStroke), maxUnbilledRetries: 0 });
  } catch (e) {
    result = { status: "blocked", reason: "preflight", key: fingerprint(input), reservation: null, simulated: false, detail: String((e as Error).message ?? e).slice(0, 300) };
  }
  const costUsd = evaluator.ledger.spentUsd;
  const obsText = evaluator.observation();
  await deps.finishRun(consumed.runId, { status: result.status === "completed" ? "completed" : "failed", costUsd, result: { ...storable(result), costModel: V3_COST_MODEL, alreadySpentUsd, observationReused: !!reuseObservation, observation: obsText ? { key: obsKey, text: obsText.slice(0, 20000) } : null, ledger: evaluator.ledger.calls, excluded: crops.excluded, adjusted: ordered.filter((c) => c.adjusted).map((c) => c.target.role) }, error: result.status === "completed" ? null : result.status === "blocked" ? `blocked: ${result.detail}` : (result.error ?? "failed") });
  return { status: 200, body: { runId: consumed.runId, costUsd, alreadySpentUsd, observationReused: !!reuseObservation, result: storable(result), excluded: crops.excluded } };
}

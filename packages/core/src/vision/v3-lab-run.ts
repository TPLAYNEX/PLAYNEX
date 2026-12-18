/**
 * GNOHUB V3 · lógica de la ruta de laboratorio REAL (la ruta web solo conecta dependencias).
 *   {action:"check", analysisId}                  → preparación sin gasto ni llamadas externas
 *   {action:"run", analysisId, confirmed:true}    → ejecución real (si TODO lo permite)
 * Del navegador solo se aceptan `action`, `analysisId` y `confirmed`. Modelo, tope, tarifas y permiso
 * salen SIEMPRE del servidor (tabla de autorizaciones de super_admin): cualquier otro campo se ignora.
 * Solo un super_admin puede lanzar la ejecución. Bloqueado por defecto ante cualquier falta.
 */
import { reserveStroke, planV3 } from "./cost-guard";
import { rubricFor } from "./rubric-volea";
import { planFromSheets, toBase64, validateSheets, type StoredSheet } from "./sheets-plan";
import { decompressPose } from "./strokes";
import { checkAuthorization, openaiV3Evaluator, V3_TRIAL_CAP_USD, type V3Authorization, type V3Transport } from "./v3-openai";
import { memoryStore, runV3, v3Key, type V3Input, type V3Result } from "./v3-pipeline";

export type StoredAnalysisV3 = {
  id: string;
  stroke: string;
  laterality: "right" | "left" | null;
  perspectiveDeg: number | null;
  contactT: number | null;
  pose: unknown;
  video: { w: number; h: number; duration: number };
  sheets: StoredSheet[];
};
export type AuthorizationRow = { model: string; max_usd_per_stroke: number; price_input: number; price_output: number; valid_until: string; revoked: boolean; approved_by: string; created_at: string };
export type LabRunRow = { status: "running" | "finishing" | "completed" | "failed"; cost_usd: number; result: unknown; error: string | null };
export type LabRunDeps = {
  /**
   * Ejecución de pago. FASE 1: la web lo fija a false (literal): «run» queda desactivado incluso para
   * super_admin, y «check» ni lee autorizaciones ni crea transporte (no hay contacto con proveedores de IA).
   */
  paidExecutionEnabled: boolean;
  caller(): Promise<{ userId: string; superAdmin: boolean } | null>;
  /** La autorización MÁS RECIENTE, leída del servidor (nunca de la petición). */
  latestAuthorization(): Promise<AuthorizationRow | null>;
  loadAnalysis(id: string): Promise<StoredAnalysisV3 | null>;
  /** null si el servidor no tiene clave: entonces no se puede ejecutar. */
  transport(): V3Transport | null;
  runs: {
    /** Reserva la clave (única). Si ya existe, devuelve la fila sin tocarla. */
    claim(key: string, analysisId: string, config: Record<string, unknown>): Promise<{ claimed: true } | { claimed: false; row: LabRunRow }>;
    /** Vuelve a reservar SOLO una prueba bloqueada sin gasto (cost 0); true si se pudo. */
    reclaimBlocked(key: string): Promise<boolean>;
    finish(key: string, patch: { status: "completed" | "failed"; cost_usd: number; result: unknown; error: string | null }): Promise<void>;
  };
  now(): Date;
};
type Out = { status: number; body: Record<string, unknown> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function toAuthorization(row: AuthorizationRow | null): V3Authorization | null {
  if (!row || row.revoked) return null;
  return { approved: true, approvedBy: row.approved_by, until: row.valid_until, model: row.model, maxUsdPerStroke: Number(row.max_usd_per_stroke), prices: { input: Number(row.price_input), output: Number(row.price_output) } };
}

/** Resultado guardable: sin imágenes, sin textos del modelo largos, sin datos de la clave. */
function storable(r: V3Result) {
  if (r.status === "blocked") return { status: r.status, reason: r.reason, detail: r.detail, simulated: r.simulated };
  return { status: r.status, simulated: r.simulated, versions: r.versions, images: r.images, calls: r.calls, costUsd: r.costUsd, score: r.score, coherence: r.coherence, reviews: r.reviews, qc: r.qc, error: r.error ?? null };
}

export async function handleV3LabRun(raw: unknown, deps: LabRunDeps): Promise<Out> {
  const who = await deps.caller();
  if (!who) return { status: 401, body: { error: "unauthorized" } };
  const b = (raw ?? {}) as { action?: unknown; analysisId?: unknown; confirmed?: unknown };
  const action = b.action === "run" ? "run" : "check";
  if (typeof b.analysisId !== "string" || !UUID.test(b.analysisId)) return { status: 400, body: { error: "invalid" } };
  if (action === "run" && !deps.paidExecutionEnabled) return { status: 403, body: { error: "paid_disabled" } };
  if (action === "run" && !who.superAdmin) return { status: 403, body: { error: "forbidden" } };

  const a = await deps.loadAnalysis(b.analysisId);
  if (!a) return { status: 404, body: { error: "not_found" } };
  const rubric = rubricFor(a.stroke);
  const sheetCheck = validateSheets(a.sheets);
  const paid = deps.paidExecutionEnabled === true;
  const auth = paid ? toAuthorization(await deps.latestAuthorization()) : null;
  let authIssue: string | null = null;
  if (paid) {
    try {
      checkAuthorization(auth?.model ?? "", auth, deps.now());
    } catch (e) {
      authIssue = (e as Error).message;
    }
  }
  const model = auth?.model ?? "gpt-6.2-sol";
  const input: V3Input = {
    analysisId: a.id,
    stroke: a.stroke,
    hand: a.laterality === "left" ? "left" : "right",
    perspectiveDeg: a.perspectiveDeg,
    videoW: a.video.w,
    videoH: a.video.h,
    duration: a.video.duration,
    impactT: a.contactT ?? 0,
    pose: decompressPose(a.pose as { t: number; p: number[] | null }[] | null),
    overviewSheets: sheetCheck.sheets.map((s) => ({ w: s.w, h: s.h })),
    model,
    imageMode: "sheets_only",
    sheetCheck,
  };
  const key = `v3:${v3Key(input, rubric)}`;
  // Datos guardados (gratis) y, aparte, lo que haría falta para una ejecución de pago
  const dataIssues = [...(rubric ? [] : [`sin escala V3 para ${a.stroke}`]), ...sheetCheck.issues, ...(a.contactT === null ? ["sin instante del impacto"] : [])];
  const paidIssues = paid ? [...(authIssue ? [authIssue] : []), ...(deps.transport() ? [] : ["el servidor no tiene clave configurada"])] : ["ejecución de pago deshabilitada (fase 1)"];
  const issues = [...dataIssues, ...paidIssues];
  // Estimación informativa (sin llamadas): la reserva que manda es la del proveedor al ejecutar
  const estimate = reserveStroke(planV3(model, { imageTokens: planFromSheets(sheetCheck).totalTokens, observeChars: 1000, rubricChars: 6800 }), V3_TRIAL_CAP_USD);
  const summary = { key, model, stroke: a.stroke, hand: input.hand, sheets: sheetCheck.sheets.map(({ role, w, h, cellSeenH }) => ({ role, w, h, cellSeenH })), quality: sheetCheck.quality, missing: planFromSheets(sheetCheck).missing, capUsd: V3_TRIAL_CAP_USD, estimate: estimate.ok ? { worstUsd: estimate.worstUsd, expectedUsd: estimate.expectedUsd, note: "estimación, no garantía" } : { blocked: estimate.reason } };
  if (action === "check") return { status: 200, body: { dataReady: dataIssues.length === 0, dataIssues, paidExecution: paid ? (paidIssues.length ? "blocked" : "ready") : "disabled", paidIssues, ...summary } };

  if (b.confirmed !== true) return { status: 400, body: { error: "confirm_required", ...summary } };
  if (issues.length) return { status: 409, body: { error: "blocked", issues, ...summary } };
  const transport = deps.transport()!;

  const claim = await deps.runs.claim(key, a.id, { kind: "v3_eval", model, capUsd: V3_TRIAL_CAP_USD, imageMode: "sheets_only", authorizedBy: auth!.approvedBy });
  if (!claim.claimed) {
    const row = claim.row;
    const blockedFree = row.status === "failed" && Number(row.cost_usd) === 0 && (row.error ?? "").startsWith("blocked");
    if (!blockedFree || !(await deps.runs.reclaimBlocked(key))) return { status: 200, body: { reused: true, run: row, ...summary } };
  }

  const valid = sheetCheck.sheets.map((s) => a.sheets[s.index]!);
  const evaluator = openaiV3Evaluator({
    model,
    transport,
    authorization: auth,
    now: deps.now,
    images: { render: async () => ({ sheets: valid.map((s, i) => ({ label: s.role === "overview" ? "vista general" : `cámara lenta ${i}`, w: sheetCheck.sheets[i]!.w, h: sheetCheck.sheets[i]!.h, dataUrl: `data:image/jpeg;base64,${toBase64(s.bytes)}` })), crops: [] }) },
  });
  let result: V3Result;
  try {
    result = await runV3(input, evaluator, { store: memoryStore(), spendAllowed: true, capUsd: V3_TRIAL_CAP_USD, maxUnbilledRetries: 1 });
  } catch (e) {
    result = { status: "blocked", reason: "preflight", key, reservation: null, simulated: false, detail: String((e as Error).message ?? e).slice(0, 300) };
  }
  const spent = evaluator.ledger.spentUsd;
  await deps.runs.finish(key, {
    status: result.status === "completed" ? "completed" : "failed",
    cost_usd: spent,
    result: storable(result),
    error: result.status === "blocked" ? `blocked: ${result.detail}`.slice(0, 1000) : result.status === "failed" ? (result.error ?? "failed").slice(0, 1000) : null,
  });
  return { status: 200, body: { reused: false, spentUsd: spent, result: storable(result), ...summary } };
}

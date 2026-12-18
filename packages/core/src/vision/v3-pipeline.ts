/**
 * GNOHUB V3 · flujo completo de laboratorio: entrada → selección de imágenes → perfil (escala) →
 * evaluación → validación (revisión obligatoria de evidencias, coherencia, duplicidades) → coste
 * agregado → resultado. El evaluador es intercambiable: aquí solo existe el SIMULADO, que no llama a
 * ningún servicio y marca todo su resultado como simulación (no es una evaluación real).
 *
 * Seguridad de gasto: antes de cualquier llamada se reserva el peor caso (≤ límite por golpe); un
 * evaluador real exige además `spendAllowed` (permiso explícito de José), que el laboratorio no da.
 * Trabajos: la clave es la huella de entradas + versiones; peticiones simultáneas con la misma
 * clave comparten un solo trabajo, y un resultado solo se reutiliza con la MISMA clave.
 */
import { actualCost, planV3, reserveStroke, STROKE_CAP_USD, type Reservation } from "./cost-guard";
import { applyReview, coherenceCheck, evidenceReviews, invalidCriteria, qcV3, scoreGlobal, type CriterionV3, type DeficiencyV3, type GlobalScore, type QcV3, type ReviewDecision, type ReviewLog, type SectionV3 } from "./eval-v3";
import { planImages, type ImagePlan } from "./image-plan";
import { planFromSheets, type SheetCheck } from "./sheets-plan";
import type { PoseFrame } from "./metrics";
import { applyLevelEvidence, LEVEL_RULE_VERSION, type LevelTrace } from "./level-evidence";
import { rubricFor, rubricText, type Rubric } from "./rubric-volea";
import { sideOfStroke } from "./stroke-identity";

export const V3_PIPELINE_VERSION = "v3-lab-0.1.0";
export const V3_PROMPT_VERSION = "v3-prompt-borrador-2026-12-18";

export type V3Input = {
  analysisId: string;
  stroke: string;
  hand: "right" | "left";
  perspectiveDeg: number | null;
  videoW: number;
  videoH: number;
  duration: number;
  impactT: number;
  pose: PoseFrame[];
  overviewSheets: { w: number; h: number }[];
  model: string;
  /**
   * "crops" (por defecto): hojas + recortes del vídeo original. "sheets_only": solo las hojas guardadas
   * (lo único disponible en el servidor); requiere su validación de calidad.
   */
  imageMode?: "crops" | "sheets_only" | "provided";
  sheetCheck?: SheetCheck;
  /** "provided": plan con los recortes REALES ya extraídos y validados (tiempos reales en `t`). */
  providedPlan?: ImagePlan;
  /** Huellas de los píxeles de cada recorte: forman parte de la clave del trabajo. */
  imageHashes?: string[];
};

/** Consumo de una llamada. input INCLUYE los tokens leídos de caché y los escritos (cada uno se cobra una vez, a su tarifa). */
export type CallUsage = { input: number; cached: number; cacheWrite: number; output: number; /** escritos con retención de 12 h (no se pide; si aparece, se para) */ cacheWrite12h?: number };
export type EvaluatorError = Error & { billed?: boolean; blocked?: boolean };

export interface V3Evaluator {
  readonly simulated: boolean;
  /**
   * Evaluadores reales: cuenta (con el proveedor) y reserva el peor caso de TODAS las fases antes de
   * la primera llamada; lanza un error con `blocked` si no cabe o falta algo. Es la reserva que manda.
   */
  preflight?(ctx: { images: ImagePlan; observePrompt: string; rubric: Rubric; rubricText: string }): Promise<{ worstUsd: number; capUsd: number }>;
  observe(r: { prompt: string; images: ImagePlan }): Promise<{ text: string; usage: CallUsage }>;
  evaluate(r: { rubric: Rubric; rubricText: string; observation: string; images: ImagePlan }): Promise<{ sections: SectionV3[]; deficiencies: DeficiencyV3[]; coherence: number | null; usage: CallUsage }>;
  review(r: { requests: ReturnType<typeof evidenceReviews>; images: ImagePlan }): Promise<{ decisions: ReviewDecision[]; usage: CallUsage }>;
}

export type V3Result =
  | { status: "blocked"; reason: "no_rubric" | "no_pose" | "insufficient_images" | "spend_not_authorized" | "over_cap" | "unknown_price" | "preflight"; key: string; reservation: Reservation | null; simulated: boolean; detail: string }
  | {
      status: "completed" | "failed";
      key: string;
      simulated: boolean;
      versions: { pipeline: string; prompt: string; rubric: string; model: string; rules?: string };
      images: { count: number; tokens: number; missing: string[]; quality: number; playerSeenPx: number | null };
      reservation: Reservation;
      calls: { name: string; usage: CallUsage; costUsd: number }[];
      costUsd: number;
      withinReservation: boolean;
      score: GlobalScore | null;
      coherence: ReturnType<typeof coherenceCheck> | null;
      reviews: ReviewLog[];
      qc: QcV3[];
      /** Evidencia por criterio ANTES de la regla de niveles altos (para recalcular sin inventar). */
      evidence?: SectionV3[];
      /** Cambios de nivel por la regla de evidencia específica (8-10), con sus motivos. */
      levelTrace?: LevelTrace[];
      attempts: number;
      error?: string;
    };

/** Huella estable (FNV-1a de 64 bits en hex) de un objeto: claves ordenadas. */
export function fingerprint(o: unknown): string {
  const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v);
  const s = JSON.stringify(canon(o));
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x811c9dc5) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** Clave del trabajo: todas las entradas que cambian el resultado y todas las versiones. */
export function v3Key(input: V3Input, rubric: Rubric | null): string {
  return fingerprint({
    pipeline: V3_PIPELINE_VERSION,
    prompt: V3_PROMPT_VERSION,
    rubric: rubric?.version ?? null,
    model: input.model,
    analysisId: input.analysisId,
    stroke: input.stroke,
    hand: input.hand,
    perspective: input.perspectiveDeg,
    video: [input.videoW, input.videoH, input.duration, input.impactT],
    sheets: input.overviewSheets,
    imageMode: input.imageMode ?? "crops",
    provided: input.providedPlan ? fingerprint(input.providedPlan) : null,
    imageHashes: input.imageHashes ?? null,
    sheetCheck: input.sheetCheck ? { sheets: input.sheetCheck.sheets, quality: input.sheetCheck.quality } : null,
    pose: fingerprint(input.pose),
  });
}

/** Almacén de trabajos (memoria en el laboratorio; inyectable para pruebas o base de datos). */
export type V3Store = { results: Map<string, V3Result>; inflight: Map<string, Promise<V3Result>> };
export const memoryStore = (): V3Store => ({ results: new Map(), inflight: new Map() });

export const V3_OBSERVE_PROMPT =
  "Eres un entrenador profesional de pádel especializado en técnica y biomecánica. Observa UNA ejecución. Describe solo lo que VES, sin notas: si corresponde al golpe indicado; por fase (espera, preparación, armado, aceleración, impacto, terminación) pies, rodillas, cadera y hombros, codo y muñeca, pala, pelota, peso y equilibrio; para cada aspecto calidad (alta, correcta, funcional, deficiente o no visible), fotograma y claridad. El contacto puede quedar entre dos fotogramas: valóralo con los de antes y después. Si algo no se ve, escribe «no visible» y por qué.";

/**
 * Ejecuta (o reutiliza) un trabajo V3. Peticiones simultáneas con la misma clave comparten el mismo
 * trabajo; un resultado completado solo se reutiliza con la misma clave (entradas y versiones).
 */
export function runV3(input: V3Input, evaluator: V3Evaluator, opts: { store: V3Store; spendAllowed: boolean; capUsd?: number; maxUnbilledRetries?: number }): Promise<V3Result> {
  const rubric = rubricFor(input.stroke);
  const key = v3Key(input, rubric);
  const done = opts.store.results.get(key);
  if (done && done.status === "completed") return Promise.resolve(done);
  const running = opts.store.inflight.get(key);
  if (running) return running;
  const p = execute(input, rubric, key, evaluator, opts).then((r) => {
    if (r.status === "completed") opts.store.results.set(key, r);
    return r;
  });
  opts.store.inflight.set(key, p);
  return p.finally(() => opts.store.inflight.delete(key));
}

async function execute(input: V3Input, rubric: Rubric | null, key: string, ev: V3Evaluator, opts: { spendAllowed: boolean; capUsd?: number; maxUnbilledRetries?: number }): Promise<V3Result> {
  if (!rubric) return { status: "blocked", reason: "no_rubric", key, reservation: null, simulated: ev.simulated, detail: `Sin escala V3 para ${input.stroke}` };
  const sheetsOnly = input.imageMode === "sheets_only";
  const provided = input.imageMode === "provided";
  if (provided && !input.providedPlan?.images.length) return { status: "blocked", reason: "insufficient_images", key, reservation: null, simulated: ev.simulated, detail: "sin recortes válidos" };
  if (sheetsOnly && !input.sheetCheck?.ok) return { status: "blocked", reason: "insufficient_images", key, reservation: null, simulated: ev.simulated, detail: (input.sheetCheck?.issues ?? ["sin validación de hojas"]).join("; ").slice(0, 300) };
  if (!sheetsOnly && !provided && !input.pose.some((f) => f.lm)) return { status: "blocked", reason: "no_pose", key, reservation: null, simulated: ev.simulated, detail: "Sin esqueleto guardado: no hay recortes" };
  // 1) Imágenes (sin inventar fotogramas) y escala del golpe
  const images = provided ? input.providedPlan! : sheetsOnly ? planFromSheets(input.sheetCheck!) : planImages({ pose: input.pose, videoW: input.videoW, videoH: input.videoH, impactT: input.impactT, hand: input.hand, duration: input.duration, overviewSheets: input.overviewSheets });
  const side = sideOfStroke(input.stroke) ?? "forehand";
  const rText = rubricText(rubric, side);
  // 2) Reserva del peor caso ANTES de cualquier llamada
  // (con evaluador real, la reserva que manda es la del proveedor en preflight; esta estimación es informativa)
  const reservation = reserveStroke(planV3(input.model, { imageTokens: images.totalTokens, observeChars: V3_OBSERVE_PROMPT.length + 300, rubricChars: rText.length + 1500 }), ev.preflight ? Number.MAX_SAFE_INTEGER : (opts.capUsd ?? STROKE_CAP_USD));
  if (!reservation.ok) return { status: "blocked", reason: reservation.reason, key, reservation, simulated: ev.simulated, detail: reservation.detail };
  // 3) Un evaluador real nunca gasta sin permiso explícito
  if (!ev.simulated && !opts.spendAllowed) return { status: "blocked", reason: "spend_not_authorized", key, reservation, simulated: false, detail: "Falta el permiso explícito de José" };
  if (!ev.simulated && !ev.preflight) return { status: "blocked", reason: "preflight", key, reservation, simulated: false, detail: "Evaluador real sin comprobación previa de coste" };
  if (ev.preflight) {
    try {
      await ev.preflight({ images, observePrompt: V3_OBSERVE_PROMPT, rubric, rubricText: rText });
    } catch (e) {
      return { status: "blocked", reason: "preflight", key, reservation, simulated: ev.simulated, detail: String((e as Error).message ?? e).slice(0, 300) };
    }
  }

  const calls: { name: string; usage: CallUsage; costUsd: number }[] = [];
  const log = (name: string, usage: CallUsage) => calls.push({ name, usage, costUsd: actualCost(input.model, usage) ?? 0 });
  let attempts = 0;
  // Solo se reintenta lo que NO se cobra (errores antes de procesar); un fallo cobrado detiene el trabajo
  const call = async <T>(f: () => Promise<T>): Promise<T> => {
    for (;;) {
      attempts++;
      try {
        return await f();
      } catch (e) {
        const err = e as EvaluatorError;
        // Cobrado, bloqueado por coste o agotados los reintentos gratuitos → se detiene
        if (err.billed !== false || err.blocked || attempts > (opts.maxUnbilledRetries ?? 2)) throw err;
      }
    }
  };
  const base = { key, simulated: ev.simulated, versions: { pipeline: V3_PIPELINE_VERSION, prompt: V3_PROMPT_VERSION, rubric: rubric.version, model: input.model, rules: LEVEL_RULE_VERSION }, images: { count: images.images.length + input.overviewSheets.length, tokens: images.totalTokens, missing: images.missing, quality: images.quality, playerSeenPx: images.images.find((i) => i.playerSeenPx !== null)?.playerSeenPx ?? null }, reservation };
  type Done = Extract<V3Result, { status: "completed" | "failed" }>;
  const finish = (extra: Partial<Done> & { status: Done["status"] }): V3Result => {
    const costUsd = Math.round(calls.reduce((a, c) => a + c.costUsd, 0) * 1e6) / 1e6;
    const r: Done = { ...base, calls, costUsd, withinReservation: costUsd <= reservation.worstUsd + 1e-9, score: null, coherence: null, reviews: [], qc: [], attempts, ...extra };
    return r;
  };
  try {
    // 4) Paso 1: observación independiente (sin escala, sin mediciones, sin notas)
    const obs = await call(() => ev.observe({ prompt: V3_OBSERVE_PROMPT, images }));
    log("observación", obs.usage);
    // 5) Paso 2: evaluación con la escala
    const out = await call(() => ev.evaluate({ rubric, rubricText: rText, observation: obs.text, images }));
    log("evaluación", out.usage);
    const invalid = out.sections.flatMap(invalidCriteria);
    if (invalid.length) return finish({ status: "failed", error: `respuesta no válida: ${invalid.slice(0, 3).join("; ")}` });
    // 6) Revisión OBLIGATORIA de evidencias (solo si falta alguna)
    let sections = out.sections;
    let reviews: ReviewLog[] = [];
    const requests = sections.flatMap(evidenceReviews);
    if (requests.length) {
      const r = await call(() => ev.review({ requests, images }));
      log("revisión de evidencias", r.usage);
      const applied = applyReview(sections, requests, r.decisions);
      sections = applied.sections;
      reviews = applied.log;
    }
    // 7) Niveles altos (8-10) solo con evidencia ESPECÍFICA del nivel (regla trazable, sin restas)
    const evidence = sections;
    const levels = applyLevelEvidence(sections, rubric);
    sections = levels.sections;
    // 8) Resultado: calidad (nota) y confianza por separado; coherencia y duplicidades
    const score = scoreGlobal(sections, images.quality);
    return finish({ status: "completed", score, coherence: coherenceCheck(out.coherence, score), reviews, qc: qcV3(sections, out.deficiencies), evidence, levelTrace: levels.trace });
  } catch (e) {
    return finish({ status: "failed", error: String((e as Error).message ?? e).slice(0, 200) });
  }
}

/**
 * Evaluador SIMULADO para probar el flujo sin coste: devuelve criterios de un escenario fijo (no
 * mira el vídeo) y un consumo de tokens igual al previsto, para validar el coste agregado.
 * Su resultado NUNCA es una evaluación real.
 */
export function simulatedEvaluator(o: { level: number; clarity: number; scenario?: "normal" | "impact_hidden" | "weak_evidence"; failFirst?: "unbilled" | "billed"; delayMs?: number; levelEvidence?: (section: string, criterion: string) => { level: number; text: string; frames: string[] }[] }): V3Evaluator & { calls: number } {
  let fail = o.failFirst;
  const ev = {
    simulated: true as const,
    calls: 0,
    async observe(r: { prompt: string; images: ImagePlan }) {
      ev.calls++;
      if (o.delayMs) await new Promise((res) => setTimeout(res, o.delayMs));
      if (fail) {
        const billed = fail === "billed";
        fail = undefined;
        throw Object.assign(new Error(billed ? "salida incompleta (cobrada)" : "error de conexión (no cobrado)"), { billed });
      }
      return { text: "SIMULACIÓN: observación ficticia", usage: { input: Math.ceil(r.prompt.length / 3.1) + r.images.totalTokens, cached: 0, cacheWrite: r.images.totalTokens, output: 1500 } };
    },
    async evaluate(r: { rubric: Rubric; rubricText: string; observation: string; images: ImagePlan }) {
      ev.calls++;
      const sections: SectionV3[] = r.rubric.sections.map((s) => ({
        key: s.key,
        criteria: s.criteria.map((c): CriterionV3 => {
          const hidden = o.scenario === "impact_hidden" && s.key === "impact_quality";
          return { id: c.id, key: c.key, dynamic: c.dynamic, level: hidden ? null : o.level, status: hidden ? "not_observable" : "seen", clarity: o.clarity, frames: o.scenario === "weak_evidence" ? ["0,00"] : ["-0,10", "0,00"], sequence: o.scenario === "weak_evidence" ? 1 : 3, phaseCovered: true, positives: o.scenario === "weak_evidence" ? [] : ["SIMULACIÓN"], missingForNext: o.level < 9 ? "SIMULACIÓN" : "", levelEvidence: o.levelEvidence?.(s.key, c.id) ?? [], deficiencies: [], reason: hidden ? "occlusion" : null };
        }),
      }));
      const fixed = r.images.totalTokens + Math.ceil(r.rubricText.length / 3.1);
      return { sections, deficiencies: [], coherence: o.level, usage: { input: fixed + 500, cached: r.images.totalTokens, cacheWrite: fixed - r.images.totalTokens, output: 2600 } };
    },
    async review(r: { requests: ReturnType<typeof evidenceReviews>; images: ImagePlan }) {
      ev.calls++;
      const decisions: ReviewDecision[] = r.requests.map((q) => ({ section: q.section, criterion: q.criterion, kind: "A" as const, level: Math.min(q.level, 7), frames: ["0,00"], note: "SIMULACIÓN" }));
      return { decisions, usage: { input: r.images.totalTokens + 900, cached: r.images.totalTokens, cacheWrite: 0, output: 500 } };
    },
  };
  return ev;
}

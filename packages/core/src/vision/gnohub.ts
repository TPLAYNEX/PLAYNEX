/**
 * GNOHUB · motor de evaluación técnica y biomecánica (referencias principales: Volumen 01 «Manual de
 * biomecánica aplicada al pádel» y Volumen 02 «Guía de captura y análisis corporal»).
 *
 * Reglas que cumple:
 *  - Identifica la variante del golpe y la lateralidad del jugador.
 *  - Verifica la calidad y la perspectiva de la grabación frente a la óptima del golpe.
 *  - Divide el gesto en preparación, carga, armado, aceleración, impacto estimado y terminación.
 *  - Analiza cada segmento corporal y su coordinación temporal.
 *  - Separa errores OBSERVADOS, posibles CAUSAS biomecánicas e HIPÓTESIS, cada uno con su confianza.
 *  - No inventa ángulos, velocidades, fuerzas ni mediciones: los números solo salen de cálculos
 *    deterministas del esqueleto; la IA explica, no mide.
 *  - No usa rangos biomecánicos arbitrarios: solo rangos validados con datos (hoy, ninguno).
 *  - No afirma el objetivo táctico si no se ha visto la trayectoria de la pelota: ese criterio se
 *    excluye y los pesos se renormalizan.
 *  - No evalúa articulaciones ocultas ni lo que la perspectiva no permite ver («no evaluable»).
 *  - Ordena los errores por su influencia potencial sobre la eficacia del golpe.
 *  - Da correcciones técnicas y ejercicios concretos.
 * Las puntuaciones son valoraciones que requieren validación; no son mediciones.
 */
import type { AreaResult, Finding } from "./methodology";

/** Fases del gesto (Volumen 02, «Segmentación temporal»). */
export const GNO_PHASES = ["preparation", "load", "backswing", "acceleration", "impact", "finish"] as const;
export type GnoPhase = (typeof GNO_PHASES)[number];

/** Segmentos corporales y pala (Volumen 01, «Variables corporales y de pala»). */
export const GNO_SEGMENTS = ["feet", "ankles", "knees", "hips_pelvis", "trunk", "shoulder", "elbow", "forearm_wrist", "racket"] as const;
export type GnoSegment = (typeof GNO_SEGMENTS)[number];

/** Pesos iniciales de la puntuación (Volumen 01, «Evaluación y validación»), en %. */
export const GNO_WEIGHTS = { preparation: 15, placement: 15, coordination: 20, impact: 25, finish: 10, tactical: 15 } as const;
export type GnoCriterion = keyof typeof GNO_WEIGHTS;
export const GNO_CRITERIA = Object.keys(GNO_WEIGHTS) as GnoCriterion[];

/** Por debajo de esta confianza, un criterio no puntúa (se trata como no evaluable). */
export const GNO_MIN_CONFIDENCE = 0.3;

export type GnoStatus = "ok" | "improve" | "error" | "not_evaluable";
export type GnoInfluence = "high" | "medium" | "low";

export type GnoError = {
  phase: GnoPhase | null;
  segment: GnoSegment | null;
  /** Lo que se VE en el vídeo. */
  observed: string;
  /** Instante (s respecto al impacto, negativo = antes) del fotograma donde se ve; null si no se sabe. */
  at: number | null;
  /** Posibles causas biomecánicas (no diagnósticos). */
  causes: string[];
  /** Hipótesis (lo que podría estar pasando y habría que confirmar). */
  hypothesis: string;
  confidence: number;
  influence: GnoInfluence;
  correction: string;
  exercise: string;
};

export type GnoReview = {
  stroke: string | null;
  laterality: "right" | "left" | null;
  capture: { view: string | null; optimal: boolean | null; quality: "good" | "limited" | "invalid"; issues: string[] };
  /** ¿Se ve la trayectoria de la pelota? Si no, no se valora el objetivo táctico. */
  ballVisible: boolean;
  phases: Partial<Record<GnoPhase, { status: GnoStatus; note: string; confidence: number }>>;
  segments: Partial<Record<GnoSegment, { status: GnoStatus; note: string; confidence: number }>>;
  coordination: { note: string; confidence: number } | null;
  criteria: Partial<Record<GnoCriterion, { score: number | null; confidence: number; note: string }>>;
  errors: GnoError[];
  strengths: { note: string; confidence: number }[];
  notEvaluable: string[];
  summary: string;
};

const clamp01 = (x: unknown) => Math.min(1, Math.max(0, Number(String(x ?? "").replace(",", ".")) || 0));
const score10 = (x: unknown): number | null => {
  if (x === null || x === undefined || x === "") return null;
  const n = Number(String(x).replace(",", "."));
  return Number.isFinite(n) ? Math.round(Math.min(10, Math.max(0, n)) * 10) / 10 : null;
};
const str = (x: unknown, max = 400) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const oneOf = <T extends string>(x: unknown, list: readonly T[]): T | null => (list.includes(x as T) ? (x as T) : null);
const STATUS = ["ok", "improve", "error", "not_evaluable"] as const;
const INFLUENCE = ["high", "medium", "low"] as const;

/** Lee la respuesta JSON de la IA (tolerante: texto alrededor, comas decimales, campos que faltan). */
export function parseGnoReview(text: string): GnoReview | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  const obj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
  const arr = (x: unknown) => (Array.isArray(x) ? x : []);
  const cap = obj(j.capture);
  const phases: GnoReview["phases"] = {};
  for (const p of GNO_PHASES) {
    const r = obj(obj(j.phases)[p]);
    if (Object.keys(r).length) phases[p] = { status: oneOf(r.status, STATUS) ?? "not_evaluable", note: str(r.note), confidence: clamp01(r.confidence) };
  }
  const segments: GnoReview["segments"] = {};
  for (const s of GNO_SEGMENTS) {
    const r = obj(obj(j.segments)[s]);
    if (Object.keys(r).length) segments[s] = { status: oneOf(r.status, STATUS) ?? "not_evaluable", note: str(r.note), confidence: clamp01(r.confidence) };
  }
  const criteria: GnoReview["criteria"] = {};
  for (const c of GNO_CRITERIA) {
    const r = obj(obj(j.criteria)[c]);
    if (Object.keys(r).length) criteria[c] = { score: score10(r.score), confidence: clamp01(r.confidence), note: str(r.note) };
  }
  const co = obj(j.coordination);
  return {
    stroke: str(j.stroke, 60) || null,
    laterality: oneOf(j.laterality, ["right", "left"] as const),
    capture: {
      view: str(cap.view, 40) || null,
      optimal: typeof cap.optimal === "boolean" ? cap.optimal : null,
      quality: oneOf(cap.quality, ["good", "limited", "invalid"] as const) ?? "limited",
      issues: arr(cap.issues).map((x) => str(x, 200)).filter(Boolean).slice(0, 6),
    },
    ballVisible: j.ball_visible === true || j.ballVisible === true,
    phases,
    segments,
    coordination: Object.keys(co).length ? { note: str(co.note, 500), confidence: clamp01(co.confidence) } : null,
    criteria,
    errors: arr(j.errors)
      .map((e) => obj(e))
      .map((e) => ({
        phase: oneOf(e.phase, GNO_PHASES),
        segment: oneOf(e.segment, GNO_SEGMENTS),
        observed: str(e.observed, 300),
        at: (() => {
          const n = Number(String(e.at ?? "").replace(",", "."));
          return e.at === null || e.at === undefined || e.at === "" || !Number.isFinite(n) ? null : Math.round(Math.max(-5, Math.min(5, n)) * 100) / 100;
        })(),
        causes: arr(e.causes).map((x) => str(x, 200)).filter(Boolean).slice(0, 4),
        hypothesis: str(e.hypothesis, 300),
        confidence: clamp01(e.confidence),
        influence: oneOf(e.influence, INFLUENCE) ?? "medium",
        correction: str(e.correction, 400),
        exercise: str(e.exercise, 400),
      }))
      .filter((e) => e.observed)
      .slice(0, 8),
    strengths: arr(j.strengths)
      .map((s) => obj(s))
      .map((s) => ({ note: str(s.note, 300), confidence: clamp01(s.confidence) }))
      .filter((s) => s.note)
      .slice(0, 5),
    notEvaluable: arr(j.not_evaluable ?? j.notEvaluable).map((x) => str(x, 200)).filter(Boolean).slice(0, 12),
    summary: str(j.summary, 800),
  };
}

/** Orden de los errores: primero los de más influencia sobre la eficacia del golpe, y con más confianza. */
export function sortGnoErrors(errors: GnoError[]): GnoError[] {
  const w = { high: 3, medium: 2, low: 1 };
  return [...errors].sort((a, b) => w[b.influence] * b.confidence - w[a.influence] * a.confidence);
}

/**
 * Nota global: media ponderada (pesos del manual) de los criterios que se han podido valorar.
 * El objetivo táctico solo cuenta si se ve la pelota; los criterios sin nota o con poca confianza
 * no cuentan; los pesos restantes se renormalizan. null si no queda nada valorable.
 */
export function gnoScore(r: Pick<GnoReview, "criteria" | "ballVisible">, weights: Record<GnoCriterion, number> = GNO_WEIGHTS): number | null {
  let sum = 0;
  let w = 0;
  for (const c of GNO_CRITERIA) {
    if (c === "tactical" && !r.ballVisible) continue;
    const v = r.criteria[c];
    if (!v || v.score === null || v.confidence < GNO_MIN_CONFIDENCE) continue;
    sum += v.score * weights[c];
    w += weights[c];
  }
  return w > 0 ? Math.round((sum / w) * 100) / 100 : null;
}

/** Nombres de los criterios para el informe. */
export const GNO_CRITERIA_NAMES: Record<GnoCriterion, string> = {
  preparation: "Preparación",
  placement: "Colocación",
  coordination: "Coordinación",
  impact: "Impacto (estimado)",
  finish: "Terminación",
  tactical: "Objetivo táctico",
};

/**
 * Evaluación para guardar a partir de la revisión: nota global, un apartado por criterio (con su
 * confianza y comentario), errores en orden de influencia y puntos fuertes.
 */
export function gnoEvaluation(r: GnoReview): { overall: number | null; confidence: number; areas: AreaResult[]; issues: Finding[]; strengths: Finding[] } {
  const usable = GNO_CRITERIA.filter((c) => (c !== "tactical" || r.ballVisible) && r.criteria[c]?.score != null && r.criteria[c]!.confidence >= GNO_MIN_CONFIDENCE);
  const areas: AreaResult[] = GNO_CRITERIA.map((c) => {
    const v = r.criteria[c];
    const ok = usable.includes(c);
    return {
      code: `gno_${c}`,
      name: GNO_CRITERIA_NAMES[c],
      score: ok ? v!.score : null,
      confidence: ok ? v!.confidence : 0,
      evaluated: ok ? 1 : 0,
      total: 1,
      ...(ok ? { ai: { score: v!.score!, note: v!.note, measured: null } } : {}),
    };
  });
  const conf = usable.length ? usable.reduce((s, c) => s + r.criteria[c]!.confidence, 0) / usable.length : 0;
  const errs = sortGnoErrors(r.errors);
  const inf = { high: 3, medium: 2, low: 1 };
  return {
    overall: gnoScore(r),
    confidence: Math.round(conf * 100) / 100,
    areas,
    issues: errs.map((e, i) => ({ indicator: `gno_error_${i + 1}`, label: e.observed, score: 0, priority: Math.round(inf[e.influence] * e.confidence * 100) / 100 })),
    strengths: r.strengths.map((s, i) => ({ indicator: `gno_strength_${i + 1}`, label: s.note, score: 0, priority: s.confidence })),
  };
}

// Arquitectura de detección (preparada para varios detectores y seguimiento de pala) ---------------

/** Detectores del cuerpo que se pueden usar (hoy, MediaPipe en el navegador). */
export const BODY_DETECTORS = ["mediapipe_pose", "mmpose_rtmpose", "motionbert_3d"] as const;
export type BodyDetector = (typeof BODY_DETECTORS)[number];

/**
 * Seguimiento de la pala (detector propio, p. ej. YOLO con puntos de empuñadura, cabeza y extremos).
 * Cada fotograma: puntos en coordenadas 0–1 de la imagen con su confianza; null si no se ve.
 */
export type RacketFrame = {
  t: number;
  grip: { x: number; y: number; c: number } | null;
  head: { x: number; y: number; c: number } | null;
  tip: { x: number; y: number; c: number } | null;
};
export type RacketTrack = { detector: string; version: string; frames: RacketFrame[] };

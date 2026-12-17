/**
 * GNOHUB · evaluación v2 (trazable).
 *
 * Mismos 6 apartados y pesos (10/15/25/25/15/10) y la misma suma del SERVIDOR que la v1. Añade:
 *  - Errores con identificador único (E1, E2…), tipo (confirmado, posible, hipótesis, adaptación
 *    funcional, limitación de perspectiva, no evaluable), base (medido, observado, inferido),
 *    gravedad, apartado principal, puntos descontados y apartados secundarios justificados.
 *  - Por apartado: lo observado, lo correcto, las deficiencias (ids de errores), las limitaciones,
 *    las evidencias y lo que falta para una puntuación superior.
 *  - Resumen para el jugador: objetivo, hasta 3 fortalezas, hasta 3 mejoras y un consejo.
 *  - Control de calidad del servidor: penalizaciones repetidas sin justificar, descuentos por
 *    hipótesis o por falta de visibilidad, y puntos no obtenidos sin deficiencia registrada.
 * El servidor NO vuelve a descontar nada: la nota es la suma de los puntos de OpenAI.
 */
import { GNO_PHASES, GNO_SEGMENTS } from "./gnohub";
import { POINTS_KEYS, POINTS_MAX, pointsTotal, type PointsEntry, type PointsKey } from "./openai-eval";

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const nullableNum = { type: ["number", "null"] } as const;
const nullableStr = { type: ["string", "null"] } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const STATUS = { type: "string", enum: ["ok", "improve", "error", "not_evaluable"] } as const;

export const ERROR_KINDS = ["confirmed", "possible", "improvable", "optimization", "hypothesis", "adaptation", "perspective_limit", "not_evaluable"] as const;
export const SEVERITIES = ["critical", "important", "moderate", "minor", "aesthetic"] as const;
export const BASES = ["measured", "observed", "inferred", "not_evaluable"] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];
export type Severity = (typeof SEVERITIES)[number];
export type Basis = (typeof BASES)[number];
const SECTION = { type: "string", enum: POINTS_KEYS } as const;

/**
 * Identificación del golpe (no puntúa): veredicto frente al golpe INDICADO, más el golpe y el lado
 * de ejecución que se VEN en los fotogramas, para avisar de discrepancias sin cambiar la selección.
 */
export const STROKE_CHECK_SCHEMA = obj({
  verdict: { type: "string", enum: ["compatible", "incompatible", "unclear"] },
  evidence: strArr,
  seen_stroke: { type: "string", description: "Golpe que se ve en los fotogramas, con su nombre en español (p. ej. «volea cortada de derecha», «bandeja»); «no claro» si no se puede saber." },
  seen_side: { type: "string", enum: ["forehand", "backhand", "unclear"], description: "Lado de ejecución visto respecto a la mano de la pala: forehand = derecha (lado de la mano dominante), backhand = revés." },
});

const evidence = obj({ t: nullableNum, observation: str, basis: { type: "string", enum: BASES } });

/** JSON Schema estricto de la evaluación v2. */
export const EVAL_SCHEMA_V2 = obj({
  stroke_check: STROKE_CHECK_SCHEMA,
  laterality_seen: { type: "string", enum: ["right", "left", "unclear"] },
  perspective_seen: { type: "string", enum: ["0", "45", "90", "135", "180", "unclear"] },
  capture: obj({ quality: { type: "string", enum: ["good", "limited", "invalid"] }, optimal: { type: ["boolean", "null"] }, issues: strArr }),
  ball_visible: { type: "boolean" },
  phases: obj(Object.fromEntries(GNO_PHASES.map((p) => [p, obj({ status: STATUS, note: str, confidence: num })]))),
  segments: obj(Object.fromEntries(GNO_SEGMENTS.map((s) => [s, obj({ status: STATUS, note: str, confidence: num })]))),
  errors: {
    type: "array",
    items: obj({
      id: str,
      name: str,
      kind: { type: "string", enum: ERROR_KINDS },
      basis: { type: "string", enum: BASES },
      phase: { type: "string", enum: [...GNO_PHASES, "none"] },
      segment: { type: "string", enum: [...GNO_SEGMENTS, "none"] },
      observed: str,
      frames: strArr,
      at: nullableNum,
      cause: str,
      consequence: str,
      severity: { type: "string", enum: SEVERITIES },
      confidence: num,
      primary: SECTION,
      deducted: nullableNum,
      secondary: { type: "array", items: obj({ section: SECTION, deducted: nullableNum, justification: str }) },
      justification: str,
      correction: str,
      exercise: str,
    }),
  },
  points: obj(
    Object.fromEntries(
      POINTS_KEYS.map((k) => [
        k,
        obj({
          points: nullableNum,
          confidence: num,
          observed: str,
          positives: strArr,
          deficiencies: strArr,
          limitations: str,
          missing_for_higher: str,
          evidence: { type: "array", items: evidence },
          justification: str,
        }),
      ]),
    ),
  ),
  strengths: { type: "array", items: obj({ note: str, at: nullableNum, confidence: num }) },
  checks: { type: "array", items: obj({ code: str, verdict: { type: "string", enum: ["ok", "wrong", "unclear"] }, note: str }) },
  not_evaluable: strArr,
  card: obj({
    objective: str,
    strengths: strArr,
    improvements: { type: "array", items: obj({ text: str, error_id: nullableStr }) },
    coach_tip: str,
  }),
  summary: str,
  overall_confidence: num,
});

export type ErrorV2 = {
  id: string;
  name: string;
  kind: ErrorKind;
  basis: Basis;
  phase: string;
  segment: string;
  observed: string;
  frames: string[];
  at: number | null;
  cause: string;
  consequence: string;
  severity: Severity;
  confidence: number;
  primary: PointsKey;
  deducted: number | null;
  secondary: { section: PointsKey; deducted: number | null; justification: string }[];
  justification: string;
  correction: string;
  exercise: string;
};
export type SectionV2 = PointsEntry & {
  observed: string;
  positives: string[];
  deficiencies: string[];
  limitations: string;
  missing_for_higher: string;
  evidence: { t: number | null; observation: string; basis?: Basis }[];
};
export type OpenAiEvalV2 = {
  stroke_check: { verdict: "compatible" | "incompatible" | "unclear"; evidence: string[]; seen_stroke?: string; seen_side?: "forehand" | "backhand" | "unclear" };
  laterality_seen: "right" | "left" | "unclear";
  perspective_seen: string;
  capture: { quality: "good" | "limited" | "invalid"; optimal: boolean | null; issues: string[] };
  ball_visible: boolean;
  phases: Record<string, { status: string; note: string; confidence: number }>;
  segments: Record<string, { status: string; note: string; confidence: number }>;
  errors: ErrorV2[];
  points: Record<PointsKey, SectionV2>;
  strengths: { note: string; at: number | null; confidence: number }[];
  checks: { code: string; verdict: "ok" | "wrong" | "unclear"; note: string }[];
  not_evaluable: string[];
  card: { objective: string; strengths: string[]; improvements: { text: string; error_id: string | null }[]; coach_tip: string };
  summary: string;
  overall_confidence: number;
};

/** Hallazgo del control de calidad (para el Debug Lab). */
export type QcFinding = { code: "duplicate_penalty" | "unconfirmed_deduction" | "visibility_deduction" | "aesthetic_deduction" | "unexplained_gap" | "unknown_error_ref" | "no_positive_evidence"; section: PointsKey | null; errorId: string | null; detail: string; points: number | null };

const INFLUENCE: Record<Severity, "high" | "medium" | "low"> = { critical: "high", important: "high", moderate: "medium", minor: "low", aesthetic: "low" };
/** No pueden restar puntos: hipótesis, optimización, adaptación funcional, límite de observación y no evaluable. */
const NON_CONFIRMED: ErrorKind[] = ["hypothesis", "optimization", "perspective_limit", "not_evaluable", "adaptation"];

/**
 * Control de calidad del SERVIDOR (no cambia la nota):
 *  - duplicate_penalty: un error que resta en más de un apartado sin justificar la consecuencia
 *    adicional, o que aparece como deficiencia en varios apartados sin estar declarado como secundario.
 *  - unconfirmed_deduction: descuento por una hipótesis, adaptación, limitación de perspectiva o algo no evaluable.
 *  - visibility_deduction: apartado con puntos descontados cuya única deficiencia es de visibilidad.
 *  - unexplained_gap: puntos no obtenidos sin ninguna deficiencia registrada (no es una penalización, se avisa).
 *  - no_positive_evidence: nota alta (≥ 85 % del máximo) sin evidencias positivas.
 */
export function qualityControl(e: Pick<OpenAiEvalV2, "errors" | "points">): QcFinding[] {
  const out: QcFinding[] = [];
  const byId = new Map(e.errors.map((x) => [x.id, x]));
  for (const err of e.errors) {
    if (NON_CONFIRMED.includes(err.kind) && ((err.deducted ?? 0) > 0 || err.secondary.some((s) => (s.deducted ?? 0) > 0)))
      out.push({ code: err.kind === "perspective_limit" || err.kind === "not_evaluable" ? "visibility_deduction" : "unconfirmed_deduction", section: err.primary, errorId: err.id, detail: `${err.kind}`, points: (err.deducted ?? 0) + err.secondary.reduce((a, s) => a + (s.deducted ?? 0), 0) });
    if (err.severity === "aesthetic" && ((err.deducted ?? 0) > 0 || err.secondary.some((x) => (x.deducted ?? 0) > 0))) out.push({ code: "aesthetic_deduction", section: err.primary, errorId: err.id, detail: "aesthetic_without_functional_consequence", points: err.deducted });
    for (const s of err.secondary) {
      if ((s.deducted ?? 0) > 0 && s.justification.trim().length < 15) out.push({ code: "duplicate_penalty", section: s.section, errorId: err.id, detail: "secondary_without_justification", points: s.deducted });
    }
    const declared = new Set<PointsKey>([err.primary, ...err.secondary.map((s) => s.section)]);
    for (const k of POINTS_KEYS) {
      if (e.points[k]?.deficiencies.includes(err.id) && !declared.has(k)) out.push({ code: "duplicate_penalty", section: k, errorId: err.id, detail: "listed_in_undeclared_section", points: null });
    }
  }
  for (const k of POINTS_KEYS) {
    const s = e.points[k];
    if (!s || s.points === null) continue;
    for (const id of s.deficiencies) if (!byId.has(id)) out.push({ code: "unknown_error_ref", section: k, errorId: id, detail: "deficiency_without_error", points: null });
    const gap = POINTS_MAX[k] - s.points;
    const known = s.deficiencies.filter((id) => byId.has(id));
    if (gap > 0.01 && !known.length) out.push({ code: "unexplained_gap", section: k, errorId: null, detail: "points_not_obtained_without_deficiency", points: Math.round(gap * 10) / 10 });
    if (gap > 0.01 && known.length && known.every((id) => NON_CONFIRMED.includes(byId.get(id)!.kind))) out.push({ code: "visibility_deduction", section: k, errorId: known.join(","), detail: "only_unconfirmed_deficiencies", points: Math.round(gap * 10) / 10 });
    if (s.points >= POINTS_MAX[k] * 0.85 && !s.positives.length) out.push({ code: "no_positive_evidence", section: k, errorId: null, detail: "high_score_without_positives", points: s.points });
  }
  return out;
}

/**
 * Pasa la evaluación v2 al formato guardado. Es un SUPERCONJUNTO de la v1 (las pantallas y el
 * cierre del análisis la leen igual) y conserva todo lo nuevo en «v2» y el control de calidad en «qc».
 */
export function toStoredReviewV2(e: OpenAiEvalV2) {
  const points = Object.fromEntries(
    POINTS_KEYS.map((k) => {
      const s = e.points[k];
      return [k, { points: s?.points ?? null, confidence: s?.confidence ?? 0, justification: s?.justification ?? "", evidence: (s?.evidence ?? []).map((x) => ({ t: x.t, observation: x.observation })) }];
    }),
  ) as Record<PointsKey, PointsEntry>;
  const total = pointsTotal(points);
  const c01 = (x: number) => Math.min(1, Math.max(0, Number(x) || 0));
  return {
    source: "openai",
    schema: "v2",
    hand: e.laterality_seen === "unclear" ? null : e.laterality_seen,
    stroke_visible: e.stroke_check.verdict !== "incompatible" || e.stroke_check.evidence.length > 0,
    matches_stroke: e.stroke_check.verdict === "compatible" ? true : e.stroke_check.verdict === "incompatible" ? false : null,
    checks: Object.fromEntries(e.checks.map((c) => [c.code, { verdict: c.verdict, note: c.note }])),
    summary: e.summary,
    points,
    total,
    overall_confidence: c01(e.overall_confidence),
    perspective_seen: e.perspective_seen,
    stroke_check: e.stroke_check,
    card: e.card,
    v2: { errors: e.errors, sections: e.points },
    qc: qualityControl(e),
    gno: {
      laterality: e.laterality_seen === "unclear" ? null : e.laterality_seen,
      capture: { view: e.perspective_seen === "unclear" ? null : `${e.perspective_seen}°`, optimal: e.capture.optimal, quality: e.capture.quality, issues: e.capture.issues },
      ball_visible: e.ball_visible,
      phases: e.phases,
      segments: e.segments,
      coordination: null,
      criteria: {},
      // Solo errores confirmados, posibles y aspectos mejorables pasan a «a mejorar»; hipótesis, optimizaciones y limitaciones no
      errors: e.errors
        .filter((x) => x.kind === "confirmed" || x.kind === "possible" || x.kind === "improvable")
        .map((x) => ({
          phase: x.phase === "none" ? null : x.phase,
          segment: x.segment === "none" ? null : x.segment,
          at: x.at,
          observed: x.observed,
          causes: x.cause ? [x.cause] : [],
          hypothesis: x.kind === "possible" ? x.cause : "",
          consequence: x.consequence,
          confidence: c01(x.confidence),
          influence: INFLUENCE[x.severity],
          correction: x.correction,
          exercise: x.exercise,
        })),
      strengths: e.strengths,
      not_evaluable: e.not_evaluable,
      summary: e.summary,
    },
  };
}
export type StoredOpenAiReviewV2 = ReturnType<typeof toStoredReviewV2>;

// Escala cualitativa ---------------------------------------------------------------------------

export type QualityBand = { min: number; label: string };
/** Escala orientativa (provisional, configurable desde administración). Sobre 100. */
export const DEFAULT_SCORE_BANDS: QualityBand[] = [
  { min: 95, label: "Excelencia técnica internacional" },
  { min: 90, label: "Referencia profesional de élite" },
  { min: 85, label: "Ejecución profesional" },
  { min: 80, label: "Alta competición" },
  { min: 75, label: "Competición avanzada" },
  { min: 70, label: "Avanzado" },
  { min: 60, label: "Intermedio alto" },
  { min: 50, label: "Intermedio" },
  { min: 40, label: "Iniciación avanzada" },
  { min: 30, label: "Principiante" },
  { min: 20, label: "Principiante con deficiencias importantes" },
  { min: 0, label: "Técnica por desarrollar" },
];

/** Bandas válidas (de mayor a menor, mínimos entre 0 y 100, la última en 0); si no, las de serie. */
export function parseScoreBands(x: unknown): QualityBand[] {
  if (!Array.isArray(x)) return DEFAULT_SCORE_BANDS;
  const b = x
    .map((r) => ({ min: Number((r as QualityBand)?.min), label: String((r as QualityBand)?.label ?? "").trim() }))
    .filter((r) => Number.isFinite(r.min) && r.min >= 0 && r.min <= 100 && r.label)
    .sort((a, c) => c.min - a.min);
  return b.length && b[b.length - 1]!.min === 0 ? b : DEFAULT_SCORE_BANDS;
}

/** Clasificación de la EJECUCIÓN de este golpe (no el nivel de la persona). */
export function bandOf(score100: number | null, bands: QualityBand[] = DEFAULT_SCORE_BANDS): string | null {
  if (score100 === null || !Number.isFinite(score100)) return null;
  return bands.find((b) => score100 >= b.min)?.label ?? null;
}

// Indicadores de fiabilidad ----------------------------------------------------------------------

/**
 * Indicadores SEPARADOS (fórmulas documentadas; ninguno es una probabilidad estadística validada):
 *  A. visual      = confianza global que declara OpenAI (overall_confidence). Autodeclarada.
 *  B. coverage    = medidas del esqueleto válidas (medidas o estimadas) / medidas calculadas.
 *  C. recording   = calidad de la grabación vista por OpenAI (good/limited/invalid) y si la
 *                   perspectiva es la óptima; visibilidad media del esqueleto (MediaPipe).
 *  D. observations= confianza de cada observación (fases, segmentos, apartados): mínimo y media.
 *  E. weighted    = puntos evaluables / 100 (cobertura ponderada por el peso de cada apartado).
 *  F. engine      = confianza del motor biomecánico = 0,5·mínimo + 0,5·media de sus factores.
 */
export function reliabilityIndicators(input: {
  review: { overall_confidence: number; total: { maxEvaluated: number }; gno: { capture: { quality: string; optimal: boolean | null }; phases: Record<string, { confidence: number }>; segments: Record<string, { confidence: number }> }; points: Record<string, { confidence: number; points: number | null }> };
  metrics: { kind: string }[];
  engine: { confidence: number; factors: Record<string, number> } | null;
}) {
  const r = input.review;
  const obs = [...Object.values(r.gno.phases), ...Object.values(r.gno.segments), ...Object.values(r.points)].map((x) => x.confidence).filter((x) => Number.isFinite(x));
  const valid = input.metrics.filter((m) => m.kind === "measured" || m.kind === "estimated").length;
  return {
    visual: r.overall_confidence,
    coverage: input.metrics.length ? valid / input.metrics.length : null,
    coverageCounts: { valid, measured: input.metrics.filter((m) => m.kind === "measured").length, total: input.metrics.length },
    recording: { quality: r.gno.capture.quality, optimal: r.gno.capture.optimal, visibility: input.engine?.factors.visibility ?? null },
    observations: obs.length ? { min: Math.min(...obs), mean: obs.reduce((a, b) => a + b, 0) / obs.length, n: obs.length } : null,
    weighted: r.total.maxEvaluated / 100,
    engine: input.engine ? input.engine.confidence : null,
  };
}

/** Avisos SENCILLOS para el jugador (solo si hay una limitación relevante). Claves de texto. */
export function playerWarnings(r: { total: { maxEvaluated: number; score100: number | null }; overall_confidence: number; gno: { capture: { quality: string; optimal: boolean | null } }; matches_stroke: boolean | null }): string[] {
  const w: string[] = [];
  if (r.matches_stroke === false) w.push("strokeMismatch");
  if (r.total.score100 === null) w.push("notEnough");
  else if (r.total.maxEvaluated < 100) w.push("partial");
  if (r.gno.capture.quality === "invalid") w.push("badRecording");
  else if (r.gno.capture.quality === "limited" || r.gno.capture.optimal === false) w.push("perspective");
  if (r.overall_confidence < 0.6) w.push("lowConfidence");
  return w;
}

/**
 * GNOHUB · evaluación por OpenAI (Structured Outputs).
 *
 * OpenAI analiza los fotogramas, las mediciones corporales y las reglas biomecánicas del golpe y
 * puntúa 6 apartados (100 puntos en total). Cada puntuación lleva su justificación con evidencias
 * visuales y temporales y su confianza. El SERVIDOR hace la suma (no la IA) y comprueba los máximos.
 * OpenAI no recibe la puntuación matemática antigua antes de evaluar.
 */
import type { AreaResult, Finding } from "./methodology";
import { GNO_PHASES, GNO_SEGMENTS } from "./gnohub";

/** Puntos máximos por apartado (total 100). */
export const POINTS_MAX = {
  preparation_reading: 10,
  positioning_distance: 15,
  kinetic_chain: 25,
  impact_quality: 25,
  racket_path: 15,
  finish_recovery: 10,
} as const;
export type PointsKey = keyof typeof POINTS_MAX;
export const POINTS_KEYS = Object.keys(POINTS_MAX) as PointsKey[];
export const POINTS_NAMES: Record<PointsKey, string> = {
  preparation_reading: "Preparación y lectura",
  positioning_distance: "Posicionamiento y distancia",
  kinetic_chain: "Cadena cinética",
  impact_quality: "Calidad del impacto",
  racket_path: "Trayectoria de la pala",
  finish_recovery: "Terminación y recuperación",
};
/** Con menos de estos puntos evaluables no hay nota global (no se inventa). */
export const MIN_EVALUABLE_POINTS = 70;

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const nullableNum = { type: ["number", "null"] } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const STATUS = { type: "string", enum: ["ok", "improve", "error", "not_evaluable"] } as const;
const obs = obj({ status: STATUS, note: str, confidence: num });

/** JSON Schema estricto de la evaluación (Structured Outputs). */
export const EVAL_SCHEMA = obj({
  stroke_check: obj({ verdict: { type: "string", enum: ["compatible", "incompatible", "unclear"] }, evidence: strArr }),
  laterality_seen: { type: "string", enum: ["right", "left", "unclear"] },
  perspective_seen: { type: "string", enum: ["0", "45", "90", "135", "180", "unclear"] },
  capture: obj({ quality: { type: "string", enum: ["good", "limited", "invalid"] }, optimal: { type: ["boolean", "null"] }, issues: strArr }),
  ball_visible: { type: "boolean" },
  phases: obj(Object.fromEntries(GNO_PHASES.map((p) => [p, obs]))),
  segments: obj(Object.fromEntries(GNO_SEGMENTS.map((s) => [s, obs]))),
  coordination: obj({ note: str, confidence: num }),
  points: obj(
    Object.fromEntries(
      POINTS_KEYS.map((k) => [
        k,
        obj({
          points: nullableNum,
          justification: str,
          evidence: { type: "array", items: obj({ t: nullableNum, observation: str }) },
          confidence: num,
        }),
      ]),
    ),
  ),
  errors: {
    type: "array",
    items: obj({
      phase: { type: "string", enum: [...GNO_PHASES, "none"] },
      segment: { type: "string", enum: [...GNO_SEGMENTS, "none"] },
      at: nullableNum,
      observed: str,
      causes: strArr,
      hypothesis: str,
      consequence: str,
      confidence: num,
      influence: { type: "string", enum: ["high", "medium", "low"] },
      correction: str,
      exercise: str,
    }),
  },
  strengths: { type: "array", items: obj({ note: str, at: nullableNum, confidence: num }) },
  checks: { type: "array", items: obj({ code: str, verdict: { type: "string", enum: ["ok", "wrong", "unclear"] }, note: str }) },
  not_evaluable: strArr,
  summary: str,
  overall_confidence: num,
});

export type PointsEntry = { points: number | null; justification: string; evidence: { t: number | null; observation: string }[]; confidence: number };
export type OpenAiEval = {
  stroke_check: { verdict: "compatible" | "incompatible" | "unclear"; evidence: string[] };
  laterality_seen: "right" | "left" | "unclear";
  perspective_seen: string;
  capture: { quality: "good" | "limited" | "invalid"; optimal: boolean | null; issues: string[] };
  ball_visible: boolean;
  phases: Record<string, { status: string; note: string; confidence: number }>;
  segments: Record<string, { status: string; note: string; confidence: number }>;
  coordination: { note: string; confidence: number };
  points: Record<PointsKey, PointsEntry>;
  errors: { phase: string; segment: string; at: number | null; observed: string; causes: string[]; hypothesis: string; consequence: string; confidence: number; influence: "high" | "medium" | "low"; correction: string; exercise: string }[];
  strengths: { note: string; at: number | null; confidence: number }[];
  checks: { code: string; verdict: "ok" | "wrong" | "unclear"; note: string }[];
  not_evaluable: string[];
  summary: string;
  overall_confidence: number;
};

const c01 = (x: unknown) => Math.min(1, Math.max(0, Number(x) || 0));

/**
 * Suma del SERVIDOR: cada apartado se limita a su máximo; los no evaluables (null o con confianza
 * < 0,2) no cuentan. Si lo evaluable suma ≥ 70 puntos posibles, la nota se lleva a 100 (parcial);
 * si no, no hay nota global.
 */
export function pointsTotal(points: Partial<Record<PointsKey, Pick<PointsEntry, "points" | "confidence">>>): {
  sum: number;
  maxEvaluated: number;
  score100: number | null;
  partial: boolean;
  byKey: Record<PointsKey, number | null>;
} {
  let sum = 0;
  let max = 0;
  const byKey = {} as Record<PointsKey, number | null>;
  for (const k of POINTS_KEYS) {
    const e = points[k];
    const v = e && e.points !== null && Number.isFinite(Number(e.points)) && c01(e.confidence) >= 0.2 ? Math.min(POINTS_MAX[k], Math.max(0, Number(e.points))) : null;
    byKey[k] = v === null ? null : Math.round(v * 10) / 10;
    if (v !== null) {
      sum += v;
      max += POINTS_MAX[k];
    }
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { sum: r(sum), maxEvaluated: max, score100: max >= MIN_EVALUABLE_POINTS ? r((sum / max) * 100) : null, partial: max > 0 && max < 100, byKey };
}

/**
 * Pasa la evaluación de OpenAI al formato guardado (compatible con el informe: técnica vista,
 * comprobación de los datos y revisión GNOHUB por fases, segmentos y errores).
 */
export function toStoredReview(e: OpenAiEval) {
  const total = pointsTotal(e.points);
  return {
    source: "openai",
    hand: e.laterality_seen === "unclear" ? null : e.laterality_seen,
    stroke_visible: e.stroke_check.verdict !== "incompatible" || e.stroke_check.evidence.length > 0,
    matches_stroke: e.stroke_check.verdict === "compatible" ? true : e.stroke_check.verdict === "incompatible" ? false : null,
    checks: Object.fromEntries(e.checks.map((c) => [c.code, { verdict: c.verdict, note: c.note }])),
    summary: e.summary,
    points: e.points,
    total,
    overall_confidence: c01(e.overall_confidence),
    perspective_seen: e.perspective_seen,
    stroke_check: e.stroke_check,
    gno: {
      laterality: e.laterality_seen === "unclear" ? null : e.laterality_seen,
      capture: { view: e.perspective_seen === "unclear" ? null : `${e.perspective_seen}°`, optimal: e.capture.optimal, quality: e.capture.quality, issues: e.capture.issues },
      ball_visible: e.ball_visible,
      phases: e.phases,
      segments: e.segments,
      coordination: e.coordination,
      criteria: {},
      errors: e.errors.map((x) => ({ ...x, phase: x.phase === "none" ? null : x.phase, segment: x.segment === "none" ? null : x.segment })),
      strengths: e.strengths,
      not_evaluable: e.not_evaluable,
      summary: e.summary,
    },
  };
}
export type StoredOpenAiReview = ReturnType<typeof toStoredReview>;

/** Evaluación para guardar: nota = suma del servidor; un apartado por bloque de puntos. */
export function pointsEvaluation(r: {
  points: StoredOpenAiReview["points"];
  total: StoredOpenAiReview["total"];
  overall_confidence: number;
  gno: { errors: Pick<OpenAiEval["errors"][number], "observed" | "influence" | "confidence">[]; strengths: { note: string; confidence: number }[] };
}): {
  overall: number | null;
  confidence: number;
  areas: AreaResult[];
  issues: Finding[];
  strengths: Finding[];
} {
  const inf = { high: 3, medium: 2, low: 1 } as const;
  const areas: AreaResult[] = POINTS_KEYS.map((k) => {
    const v = r.total.byKey[k];
    const e = r.points[k];
    const score10 = v === null ? null : Math.round((v / POINTS_MAX[k]) * 100) / 10;
    return {
      code: `pts_${k}`,
      name: `${POINTS_NAMES[k]} (${v === null ? "—" : v}/${POINTS_MAX[k]})`,
      score: score10,
      confidence: e ? c01(e.confidence) : 0,
      evaluated: v === null ? 0 : 1,
      total: 1,
      ...(score10 !== null && e ? { ai: { score: score10, note: e.justification, measured: null } } : {}),
    };
  });
  const errs = [...r.gno.errors].sort((a, b) => inf[b.influence] * b.confidence - inf[a.influence] * a.confidence);
  return {
    overall: r.total.score100 === null ? null : Math.round(r.total.score100) / 10,
    confidence: r.overall_confidence,
    areas,
    issues: errs.map((x, i) => ({ indicator: `oa_error_${i + 1}`, label: x.observed, score: 0, priority: Math.round(inf[x.influence] * x.confidence * 100) / 100 })),
    strengths: r.gno.strengths.map((s, i) => ({ indicator: `oa_strength_${i + 1}`, label: s.note, score: 0, priority: s.confidence })),
  };
}

const MOMENT: Record<string, string> = {
  preparation: "En la preparación",
  load: "En la carga",
  backswing: "En el armado",
  acceleration: "Justo antes del impacto",
  impact: "En el impacto",
  finish: "En la terminación",
};

/**
 * Informe para leer en 45 segundos, escrito SOLO con lo que OpenAI ya ha evaluado (resumen,
 * errores por prioridad con su corrección y ejercicio, puntos fuertes y nota). Sin otra llamada de
 * pago y sin añadir nada que no esté en la evaluación.
 */
export function reportFromEval(r: Pick<StoredOpenAiReview, "summary" | "total" | "gno">): string {
  const inf = { high: 3, medium: 2, low: 1 } as const;
  const errs = [...r.gno.errors].sort((a, b) => inf[b.influence] * b.confidence - inf[a.influence] * a.confidence).slice(0, 3);
  const lines: string[] = [];
  const score = r.total.score100;
  lines.push(
    `**En resumen:** ${score === null ? `Sin nota global: en este vídeo solo se han podido evaluar ${r.total.maxEvaluated} de 100 puntos (hacen falta 70).` : `${(score / 10).toFixed(1).replace(".", ",")}/10${r.total.partial ? ` (sobre ${r.total.maxEvaluated} puntos evaluables)` : ""}.`} ${r.summary}`.trim(),
  );
  if (errs.length) {
    lines.push("", "**Dónde fallas y cómo mejorarlo**");
    for (const e of errs) {
      const moment = e.phase ? MOMENT[e.phase] : null;
      const why = e.consequence ? ` ${e.consequence.replace(/\.?$/, ".")}` : "";
      const fix = e.correction ? ` **Corrección:** ${e.correction.replace(/\.?$/, ".")}` : "";
      lines.push(`- ${moment ? `${moment}: ` : ""}${e.observed.replace(/\.?$/, ".")}${why}${fix}`);
    }
  }
  if (r.gno.strengths.length) {
    lines.push("", "**Lo que haces bien:**");
    for (const s of r.gno.strengths.slice(0, 2)) lines.push(`- ${s.note}`);
  }
  const ex = errs.find((e) => e.exercise)?.exercise;
  if (ex) lines.push("", `**Ejercicio clave:** ${ex}`);
  return lines.join("\n");
}

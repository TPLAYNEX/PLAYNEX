/**
 * PuntoLab Vision · motor de evaluación.
 * La metodología es configuración con versiones (no código): áreas con peso,
 * indicadores ligados a una métrica, valores de referencia y relación con
 * los errores. El motor solo aplica esa configuración a métricas reales.
 */
import type { Metric } from "./metrics";

export type Scale =
  | { type: "higher"; poor: number; good: number; excellent: number } // más es mejor
  | { type: "lower"; excellent: number; good: number; poor: number } // menos es mejor
  | { type: "range"; min: number; max: number; tolerance: number }; // dentro del rango es lo ideal

export type Indicator = {
  code: string;
  name: string;
  area: string;
  metric: string;
  scale: Scale;
  weight: number; // peso dentro del área
  impact: number; // 1–5: cuánto influye en el rendimiento (prioriza el entrenamiento)
  issue: string; // cómo se nombra el error
  strength: string; // cómo se nombra el punto fuerte
};

export type MethodologyConfig = {
  areas: { code: string; name: string; weight: number }[];
  indicators: Indicator[];
  rules: { focusCount: number; weeks: number; reevaluateAfterDays: number; strengthMin: number; issueMax: number };
};

export type IndicatorResult = {
  code: string;
  name: string;
  area: string;
  value: number | null;
  unit: string;
  kind: Metric["kind"];
  score: number | null; // 0–10, null = no evaluable
  confidence: number;
  /** Cuánto cuenta en la evaluación (1 = todo; menos si es una estimación poco fiable). */
  weight: number;
};
export type AreaResult = {
  code: string;
  name: string;
  score: number | null;
  confidence: number;
  evaluated: number;
  total: number;
  /** Revisión de la IA viendo el vídeo (si la hay): su nota, su comentario y la nota de los datos medidos. */
  ai?: { score: number; note: string; measured: number | null };
};
export type Finding = { indicator: string; label: string; score: number; priority: number };
export type Evaluation = {
  overall: number | null;
  confidence: number;
  areas: AreaResult[];
  indicators: IndicatorResult[];
  strengths: Finding[];
  issues: Finding[];
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Puntuación 0–10 de un valor según su escala: «malo» = 3, «bueno» = 7, «excelente» = 10. */
export function scoreValue(value: number, scale: Scale): number {
  // Escala exigente: «bien» es un 6, el umbral de «excelente» un 9 y el 10 solo llega pasándolo con
  // margen. Los 9–10 son de golpes de profesional, casi perfectos.
  const lerp = (v: number, a: number, b: number, sa: number, sb: number) => (a === b ? sb : sa + ((v - a) / (b - a)) * (sb - sa));
  if (scale.type === "range") {
    if (value >= scale.min && value <= scale.max) {
      // Dentro del rango: 9 en los bordes y 10 en el centro
      const half = (scale.max - scale.min) / 2;
      const fromCenter = half > 0 ? Math.abs(value - (scale.min + half)) / half : 0;
      return r2(10 - fromCenter);
    }
    const off = value < scale.min ? scale.min - value : value - scale.max;
    return r2(clamp(9 - 7 * (off / scale.tolerance), 0, 10));
  }
  // Se pasa todo a «más es mejor» invirtiendo el signo en las escalas «menos es mejor»
  const s = scale.type === "higher" ? 1 : -1;
  const v = s * value;
  const poor = s * scale.poor;
  const good = s * scale.good;
  const exc = s * scale.excellent;
  const margin = Math.abs(exc - good) / 2 || 1;
  let score: number;
  if (v >= exc) score = lerp(Math.min(v, exc + margin), exc, exc + margin, 9, 10);
  else if (v >= good) score = lerp(v, good, exc, 6, 9);
  else if (v >= poor) score = lerp(v, poor, good, 3, 6);
  else score = lerp(v, poor - (good - poor), poor, 0, 3);
  return r2(clamp(score, 0, 10));
}

/** Fiabilidad por debajo de la cual un dato estimado cuenta todavía menos. */
export const LOW_RELIABILITY = 0.4;

/**
 * Peso de un dato en la evaluación: lo medido cuenta entero; lo ESTIMADO no es certero y apenas
 * puntúa: entre un 5 % y un 15 % de un dato medido, según su fiabilidad.
 */
export function dataWeight(m: Pick<Metric, "kind" | "confidence">): number {
  if (m.kind !== "estimated") return 1;
  return r2(0.05 + 0.1 * clamp(m.confidence, 0, 1));
}

/**
 * Topes de la nota global según lo que se ha MEDIDO de verdad:
 *  - sin ningún dato medido (solo estimados) no pasa de 5;
 *  - para entrar en 9–10 (profesional) hay que haber medido al menos el 70 % de los parámetros.
 */
export const ONLY_ESTIMATED_CAP = 5;
export const PRO_MIN_MEASURED_SHARE = 0.7;
export const NOT_PRO_CAP = 8.9;

/** Aplica la metodología a las métricas de un análisis. */
export function evaluate(metrics: Metric[], config: MethodologyConfig): Evaluation {
  const byCode = new Map(metrics.map((m) => [m.code, m]));
  const indicators: IndicatorResult[] = config.indicators.map((ind) => {
    const m = byCode.get(ind.metric);
    const ok = m && m.kind !== "not_evaluable" && m.value !== null && Number.isFinite(m.value);
    return {
      code: ind.code,
      name: ind.name,
      area: ind.area,
      value: m?.value ?? null,
      unit: m?.unit ?? "",
      kind: m?.kind ?? "not_evaluable",
      score: ok ? scoreValue(m!.value!, ind.scale) : null,
      confidence: ok ? m!.confidence : 0,
      weight: ok ? dataWeight(m!) : 0,
    };
  });

  const areas: AreaResult[] = config.areas.map((a) => {
    const defs = config.indicators.filter((i) => i.area === a.code);
    const done = defs.map((d) => ({ d, r: indicators.find((x) => x.code === d.code)! })).filter((x) => x.r.score !== null);
    const w = done.reduce((s, x) => s + x.d.weight * x.r.weight, 0);
    return {
      code: a.code,
      name: a.name,
      score: w > 0 ? r2(done.reduce((s, x) => s + x.r.score! * x.d.weight * x.r.weight, 0) / w) : null,
      confidence: done.length ? r2(done.reduce((s, x) => s + x.r.confidence, 0) / done.length) : 0,
      evaluated: done.length,
      total: defs.length,
    };
  });

  const scored = areas.filter((a) => a.score !== null);
  const aw = scored.reduce((s, a) => s + (config.areas.find((x) => x.code === a.code)?.weight ?? 0), 0);
  let overall = aw > 0 ? r2(scored.reduce((s, a) => s + a.score! * (config.areas.find((x) => x.code === a.code)?.weight ?? 0), 0) / aw) : null;
  const measured = indicators.filter((i) => i.score !== null && i.kind === "measured").length;
  if (overall !== null) {
    if (measured === 0) overall = Math.min(overall, ONLY_ESTIMATED_CAP);
    else if (measured / Math.max(1, config.indicators.length) < PRO_MIN_MEASURED_SHARE) overall = Math.min(overall, NOT_PRO_CAP);
  }
  const confidence = scored.length ? r2(scored.reduce((s, a) => s + a.confidence, 0) / scored.length) : 0;

  const def = (code: string) => config.indicators.find((i) => i.code === code)!;
  const evaluated = indicators.filter((i) => i.score !== null);
  // Un punto fuerte tiene que estar MEDIDO; lo estimado no se da por bueno
  const strengths = evaluated
    .filter((i) => i.kind === "measured" && i.score! >= config.rules.strengthMin)
    .sort((a, b) => b.score! - a.score!)
    .slice(0, 3)
    .map((i) => ({ indicator: i.code, label: def(i.code).strength, score: i.score!, priority: 0 }));
  const issues = evaluated
    .filter((i) => i.score! < config.rules.issueMax)
    .map((i) => ({ indicator: i.code, label: def(i.code).issue, score: i.score!, priority: r2(def(i.code).impact * ((10 - i.score!) / 10) * i.confidence) }))
    .sort((a, b) => b.priority - a.priority);

  return { overall, confidence, areas, indicators, strengths, issues };
}

/**
 * Fiabilidad de una evaluación (0–100 %): qué parte de los parámetros de la metodología se ha
 * podido medir y con qué calidad. Con pocos parámetros (por ejemplo, un solo ángulo que no deja
 * ver casi nada) la nota se da igualmente, pero con una fiabilidad baja.
 *   fiabilidad = parámetros medidos / parámetros totales × (0,6 + 0,4 × calidad media de los medidos)
 */
export function reliability(ev: Pick<Evaluation, "indicators">): { pct: number; evaluated: number; total: number } {
  const total = ev.indicators.length;
  const done = ev.indicators.filter((i) => i.score !== null);
  if (!total || !done.length) return { pct: 0, evaluated: 0, total };
  const quality = done.reduce((s, i) => s + clamp(Number(i.confidence) || 0, 0, 1), 0) / done.length;
  return { pct: Math.round((done.length / total) * (0.6 + 0.4 * quality) * 100), evaluated: done.length, total };
}

/**
 * Rango de referencia de un dato, para enseñarlo junto a su valor:
 *  - correct: lo que ya es correcto (nota 6 o más);
 *  - ideal: lo de nivel profesional (nota 9 o más).
 * Cada uno con mínimo y/o máximo (sin uno de ellos = sin límite por ese lado).
 */
export type MetricTarget = { correct: { min?: number; max?: number }; ideal: { min?: number; max?: number } };

export function metricTarget(scale: Scale): MetricTarget {
  if (scale.type === "higher") return { correct: { min: scale.good }, ideal: { min: scale.excellent } };
  if (scale.type === "lower") return { correct: { max: scale.good }, ideal: { max: scale.excellent } };
  return { correct: { min: scale.min - scale.tolerance, max: scale.max + scale.tolerance }, ideal: { min: scale.min, max: scale.max } };
}

/** ¿Dónde queda el valor? «ideal» (≥ 9), «ok» (≥ 6), «near» (≥ 4) o «out». */
export function metricStatus(value: number, scale: Scale): "ideal" | "ok" | "near" | "out" {
  const s = scoreValue(value, scale);
  return s >= 9 ? "ideal" : s >= 6 ? "ok" : s >= 4 ? "near" : "out";
}

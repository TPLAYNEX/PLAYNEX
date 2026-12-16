/**
 * PuntoLab Vision · revisión visual de la IA.
 *
 * Las medidas del esqueleto no ven la empuñadura ni la calidad real del gesto. Por eso la IA mira
 * el vídeo del golpe (vista general + cámara lenta) y puntúa, de forma exigente,
 * lo que se ve. Esas notas entran en la evaluación y además ponen TOPE a la nota global: el golpe
 * no puede sacar más nota de la que se ve en el vídeo.
 */
import type { AreaResult } from "./methodology";
import type { Metric } from "./metrics";

/** Lo que revisa la IA en las fotos, en orden del golpe. */
export const VISUAL_ITEMS = ["ai_grip", "ai_trunk", "ai_shoulders", "ai_racket_prep", "ai_kinetic_chain", "ai_finish"] as const;
export type VisualItem = (typeof VISUAL_ITEMS)[number];

export type VisualReview = {
  /** ¿Se ve un golpe en el momento elegido? */
  strokeVisible: boolean;
  /** ¿Coincide con el golpe indicado? null si no se puede saber. */
  matchesStroke: boolean | null;
  /** Qué golpe parece, si no coincide. */
  looksLike: string | null;
  items: Partial<Record<VisualItem, { score: number | null; note: string }>>;
  /** Revisión de cada dato del esqueleto viendo el vídeo: ok (se ve así), wrong (no coincide), unclear. */
  checks: Record<string, MetricCheck>;
  /** Mano con la que se ve que sujeta la pala (no la del perfil). */
  hand: "right" | "left" | null;
  /** Nota de la IA para los apartados de la evaluación general (técnica, mecánica, antes y después). */
  areas: Partial<Record<VisualArea, { score: number | null; note: string }>>;
  /** Nota visual global de la IA (0–10), exigente. */
  overall: number | null;
  summary: string;
};

const clampScore = (n: unknown): number | null => {
  const x = typeof n === "number" ? n : typeof n === "string" ? Number(n.replace(",", ".")) : NaN;
  return Number.isFinite(x) ? Math.round(Math.min(10, Math.max(0, x)) * 10) / 10 : null;
};

/** Lee la respuesta (JSON) de la IA de forma segura. null si no se entiende. */
export type MetricCheck = { verdict: "ok" | "wrong" | "unclear"; note: string };

/** Apartados de la evaluación general que la IA revisa viendo el vídeo. */
export const VISUAL_AREAS = ["tecnica", "mecanica", "antes", "despues"] as const;
export type VisualArea = (typeof VISUAL_AREAS)[number];
/** Cuánto pesa lo que ve la IA frente a los datos del esqueleto en esos apartados. */
export const VISUAL_AREA_WEIGHT = 0.7;

export function parseVisualReview(text: string): VisualReview | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  const rawItems = (j.items ?? {}) as Record<string, { score?: unknown; note?: unknown } | undefined>;
  const items: VisualReview["items"] = {};
  for (const code of VISUAL_ITEMS) {
    const r = rawItems[code] ?? rawItems[code.replace(/^ai_/, "")];
    if (!r) continue;
    items[code] = { score: clampScore(r.score), note: String(r.note ?? "").slice(0, 300) };
  }
  const rawAreas = (j.areas ?? {}) as Record<string, { score?: unknown; note?: unknown } | undefined>;
  const areas: VisualReview["areas"] = {};
  for (const code of VISUAL_AREAS) {
    const r = rawAreas[code];
    if (r) areas[code] = { score: clampScore(r.score), note: String(r.note ?? "").slice(0, 300) };
  }
  const rawChecks = (j.checks ?? {}) as Record<string, { verdict?: unknown; note?: unknown } | undefined>;
  const checks: Record<string, MetricCheck> = {};
  for (const [code, c] of Object.entries(rawChecks)) {
    if (!c || !/^[a-z0-9_]{2,60}$/.test(code)) continue;
    const v = String(c.verdict ?? "").toLowerCase();
    const verdict = v === "ok" || v === "wrong" || v === "unclear" ? v : null;
    if (verdict) checks[code] = { verdict, note: String(c.note ?? "").slice(0, 200) };
  }
  return {
    checks,
    strokeVisible: j.stroke_visible !== false && j.strokeVisible !== false,
    matchesStroke: typeof j.matches_stroke === "boolean" ? j.matches_stroke : typeof j.matchesStroke === "boolean" ? j.matchesStroke : null,
    looksLike: typeof (j.looks_like ?? j.looksLike) === "string" && String(j.looks_like ?? j.looksLike).trim() ? String(j.looks_like ?? j.looksLike).trim().slice(0, 80) : null,
    items,
    areas,
    hand: j.hand === "right" || j.hand === "left" ? j.hand : null,
    overall: clampScore(j.overall),
    summary: String(j.summary ?? "").slice(0, 600),
  };
}

/** Convierte la revisión en medidas (las que no se ven quedan «no evaluables»). */
export function visualMetrics(r: VisualReview): Metric[] {
  return VISUAL_ITEMS.map((code) => {
    const it = r.items[code];
    if (!r.strokeVisible || !it || it.score === null) {
      return { code, value: null, unit: "/10", kind: "not_evaluable", confidence: 0, frames: 0, note: it?.note || "No se ve en el vídeo" };
    }
    return { code, value: it.score, unit: "/10", kind: "measured", confidence: 0.7, frames: 48, note: `Revisado por PuntoLab: ${it.note}`.slice(0, 300) };
  });
}

/**
 * Tope de la nota global por lo que se ve:
 *  - si en el momento elegido no se ve un golpe, como mucho un 3;
 *  - si no es el golpe indicado, como mucho un 4;
 *  - si no, como mucho la nota visual de la IA + 0,5.
 */
export function visualCap(overall: number | null, r: VisualReview | null): number | null {
  if (overall === null || !r) return overall;
  let cap = 10;
  if (!r.strokeVisible) cap = 3;
  else if (r.matchesStroke === false) cap = 4;
  else if (r.overall !== null) cap = r.overall + 0.5;
  return Math.round(Math.min(overall, cap) * 100) / 100;
}

/**
 * Los apartados Técnica, Mecánica del golpe, Antes y Después los revisa también la IA viendo el vídeo:
 * su nota pesa un 70 % y la de los datos del esqueleto un 30 % (si no hay datos, solo la de la IA).
 * Después se recalcula la nota global con los pesos de la metodología.
 */
export function applyVisualAreas<E extends { overall: number | null; areas: AreaResult[] }>(
  ev: E,
  r: VisualReview | null,
  areaWeights: { code: string; weight: number }[],
): E {
  if (!r || !r.strokeVisible) return ev;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  let changed = false;
  const areas = ev.areas.map((a) => {
    const v = (r.areas as Record<string, { score: number | null; note: string } | undefined>)[a.code];
    if (!v || v.score === null) return a;
    changed = true;
    const score = a.score === null ? v.score : r2(VISUAL_AREA_WEIGHT * v.score + (1 - VISUAL_AREA_WEIGHT) * a.score);
    return { ...a, score, ai: { score: v.score, note: v.note, measured: a.score } };
  });
  if (!changed) return ev;
  const wOf = (code: string) => areaWeights.find((x) => x.code === code)?.weight ?? 0;
  const scored = areas.filter((a) => a.score !== null && wOf(a.code) > 0);
  const aw = scored.reduce((s, a) => s + wOf(a.code), 0);
  const overall = aw > 0 ? r2(scored.reduce((s, a) => s + a.score! * wOf(a.code), 0) / aw) : ev.overall;
  return { ...ev, areas, overall };
}

/**
 * Todos los datos del esqueleto los revisa PuntoLab viendo el vídeo:
 *  - «ok»: se ve así → cuenta con más confianza;
 *  - «wrong»: no coincide con el vídeo → no se tiene en cuenta (no evaluable);
 *  - «unclear»: no se ve claro → se queda como estaba, con el aviso.
 */
export function applyMetricChecks<M extends Metric>(metrics: M[], r: VisualReview | null): M[] {
  if (!r) return metrics;
  return metrics.map((m) => {
    const c = r.checks?.[m.code];
    if (!c || m.code.startsWith("ai_") || m.kind === "not_evaluable") return m;
    if (c.verdict === "wrong") return { ...m, kind: "not_evaluable", value: null, confidence: 0, note: `PuntoLab no lo ve así en el vídeo${c.note ? `: ${c.note}` : ""}`.slice(0, 300) };
    if (c.verdict === "ok") return { ...m, confidence: Math.max(m.confidence, 0.8), note: `Revisado por PuntoLab${c.note ? `: ${c.note}` : ""}`.slice(0, 300) };
    return { ...m, note: `PuntoLab no lo ve claro en el vídeo${c.note ? `: ${c.note}` : ""}`.slice(0, 300) };
  });
}

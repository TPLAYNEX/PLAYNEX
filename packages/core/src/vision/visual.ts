/**
 * PuntoLab Vision · revisión visual de la IA.
 *
 * Las medidas del esqueleto no ven la empuñadura ni la calidad real del gesto. Por eso la IA mira
 * una tira de 6 fotos del golpe (preparación → impacto → terminación) y puntúa, de forma exigente,
 * lo que se ve. Esas notas entran en la evaluación y además ponen TOPE a la nota global: el golpe
 * no puede sacar más nota de la que se ve en las fotos.
 */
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
  /** Nota visual global de la IA (0–10), exigente. */
  overall: number | null;
  summary: string;
};

const clampScore = (n: unknown): number | null => {
  const x = typeof n === "number" ? n : typeof n === "string" ? Number(n.replace(",", ".")) : NaN;
  return Number.isFinite(x) ? Math.round(Math.min(10, Math.max(0, x)) * 10) / 10 : null;
};

/** Lee la respuesta (JSON) de la IA de forma segura. null si no se entiende. */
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
  return {
    strokeVisible: j.stroke_visible !== false,
    matchesStroke: typeof j.matches_stroke === "boolean" ? j.matches_stroke : null,
    looksLike: typeof j.looks_like === "string" && j.looks_like.trim() ? j.looks_like.trim().slice(0, 80) : null,
    items,
    overall: clampScore(j.overall),
    summary: String(j.summary ?? "").slice(0, 600),
  };
}

/** Convierte la revisión en medidas (las que no se ven quedan «no evaluables»). */
export function visualMetrics(r: VisualReview): Metric[] {
  return VISUAL_ITEMS.map((code) => {
    const it = r.items[code];
    if (!r.strokeVisible || !it || it.score === null) {
      return { code, value: null, unit: "/10", kind: "not_evaluable", confidence: 0, frames: 0, note: it?.note || "No se ve en las fotos" };
    }
    return { code, value: it.score, unit: "/10", kind: "measured", confidence: 0.7, frames: 6, note: `Revisión visual de la IA: ${it.note}`.slice(0, 300) };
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

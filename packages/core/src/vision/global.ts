/**
 * PLAYNEX Vision · evaluación global del jugador.
 * Junta SOLO los análisis que el jugador ha añadido al global (los demás quedan en borrador),
 * separados por familia de golpe. Cada análisis pesa según su fiabilidad.
 */
import type { AreaResult } from "./methodology";
import { STROKE_CATEGORIES, strokeCategory, type StrokeCategory } from "./strokes";

export type GlobalInput = {
  stroke: string | null;
  overall: number | null;
  confidence: number;
  areas: Pick<AreaResult, "code" | "name" | "score">[];
};

/** Áreas que ya no se evalúan. */
export const RETIRED_AREAS: readonly string[] = ["desplazamientos"];

export type GlobalSummary = { overall: number | null; confidence: number; count: number; areas: { code: string; name: string; score: number | null }[] };
export type GlobalEvaluation = GlobalSummary & { byCategory: Record<StrokeCategory, GlobalSummary> };

const r2 = (n: number) => Math.round(n * 100) / 100;

function summarize(items: GlobalInput[]): GlobalSummary {
  const valid = items.filter((i) => i.overall !== null && Number.isFinite(Number(i.overall)));
  const w = (i: GlobalInput) => Math.max(0.05, Number(i.confidence) || 0);
  const wsum = valid.reduce((a, i) => a + w(i), 0);
  const overall = wsum ? r2(valid.reduce((a, i) => a + Number(i.overall) * w(i), 0) / wsum) : null;
  const areaMap = new Map<string, { name: string; sum: number; wsum: number }>();
  for (const i of items) {
    // «Desplazamientos» ya no forma parte de la evaluación (metodología v3); se ignora en análisis antiguos
    for (const a of i.areas.filter((x) => !RETIRED_AREAS.includes(x.code))) {
      const cur = areaMap.get(a.code) ?? { name: a.name, sum: 0, wsum: 0 };
      if (a.score !== null && Number.isFinite(Number(a.score))) {
        cur.sum += Number(a.score) * w(i);
        cur.wsum += w(i);
      }
      areaMap.set(a.code, cur);
    }
  }
  return {
    overall,
    confidence: valid.length ? r2(valid.reduce((a, i) => a + (Number(i.confidence) || 0), 0) / valid.length) : 0,
    count: items.length,
    areas: [...areaMap].map(([code, a]) => ({ code, name: a.name, score: a.wsum ? r2(a.sum / a.wsum) : null })),
  };
}

export function globalEvaluation(items: GlobalInput[]): GlobalEvaluation {
  const byCategory = Object.fromEntries(
    STROKE_CATEGORIES.map((c) => [c, summarize(items.filter((i) => i.stroke && strokeCategory(i.stroke) === c))]),
  ) as Record<StrokeCategory, GlobalSummary>;
  return { ...summarize(items), byCategory };
}

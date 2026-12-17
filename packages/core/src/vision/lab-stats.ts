import { POINTS_KEYS, POINTS_MAX, type PointsKey } from "./openai-eval";

/**
 * Calibración frente a entrenadores (todo en escala /10 por apartado):
 *  - diferencia por apartado = IA − entrenador (positiva: la IA sobrevalora);
 *  - error absoluto medio (MAE) por apartado y global;
 *  - tendencia = media de las diferencias (sobrevalora > 0, infravalora < 0);
 *  - consistencia = desviación típica de la nota global entre repeticiones de la misma configuración.
 */
export type LabRow = { id: string; label: string; config: string; scores: Partial<Record<PointsKey, number | null>>; total100: number | null };

export const pointsTo10 = (k: PointsKey, pts: number | null | undefined) => (pts === null || pts === undefined ? null : Math.round((pts / POINTS_MAX[k]) * 100) / 10);

export function labCalibration(rows: LabRow[], refs: { scores: Partial<Record<PointsKey, number>> }[]) {
  if (!refs.length) return null;
  const ref = Object.fromEntries(POINTS_KEYS.map((k) => {
    const v = refs.map((r) => r.scores[k]).filter((x): x is number => typeof x === "number");
    return [k, v.length ? v.reduce((a, b) => a + b, 0) / v.length : null];
  })) as Record<PointsKey, number | null>;
  const per = rows.map((r) => ({
    id: r.id,
    diffs: Object.fromEntries(POINTS_KEYS.map((k) => [k, r.scores[k] !== null && r.scores[k] !== undefined && ref[k] !== null ? Math.round((r.scores[k]! - ref[k]!) * 10) / 10 : null])) as Record<PointsKey, number | null>,
  }));
  const bySection = Object.fromEntries(POINTS_KEYS.map((k) => {
    const d = per.map((p) => p.diffs[k]).filter((x): x is number => x !== null);
    return [k, d.length ? { mae: Math.round((d.reduce((a, b) => a + Math.abs(b), 0) / d.length) * 100) / 100, bias: Math.round((d.reduce((a, b) => a + b, 0) / d.length) * 100) / 100 } : null];
  })) as Record<PointsKey, { mae: number; bias: number } | null>;
  const all = per.flatMap((p) => Object.values(p.diffs).filter((x): x is number => x !== null));
  const groups = new Map<string, number[]>();
  for (const r of rows) if (r.total100 !== null) groups.set(r.config, [...(groups.get(r.config) ?? []), r.total100]);
  const consistency = [...groups.entries()].filter(([, v]) => v.length > 1).map(([config, v]) => {
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    return { config, n: v.length, sd: Math.round(Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)) * 100) / 100 };
  });
  return {
    ref,
    per,
    bySection,
    mae: all.length ? Math.round((all.reduce((a, b) => a + Math.abs(b), 0) / all.length) * 100) / 100 : null,
    bias: all.length ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 100) / 100 : null,
    consistency,
  };
}

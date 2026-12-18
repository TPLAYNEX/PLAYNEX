/**
 * GNOHUB V3 · historial y saldo del laboratorio (SOLO LECTURA, sin coste).
 * Resume las pruebas guardadas de un análisis sin exponer imágenes, textos del modelo (la observación
 * solo se indica si existe) ni datos de otras personas. El saldo es PRUDENTE:
 *  - prueba en curso (o interrumpida sin cerrar) → su peor caso reservado completo;
 *  - terminada → su coste; las contadas con el cálculo antiguo (sin tarifa de escritura en caché) × 1,25.
 */
import { scoreGlobal, type GlobalScore, type SectionV3 } from "./eval-v3";
import { applyLevelEvidence, LEVEL_RULE_VERSION } from "./level-evidence";
import { RUBRIC_VOLEA_CORTADA } from "./rubric-volea";
import { V3_TRIAL_CAP_USD } from "./v3-openai";
import { V3_COST_MODEL, V3_LAB_JOINT_CAP_USD, V3_STROKE_CUMULATIVE_CAP_USD } from "./v3-sol-run";

/** Una prueba «en curso» sin cerrar tras este tiempo se considera interrumpida (p. ej. el servidor se cortó). */
export const V3_STALE_RUN_MINUTES = 15;

export type RunRow = { id?: string; created_at?: string; completed_at?: string | null; status: string; cost_usd: number | string; planned_worst_usd: number | string; model?: string; error?: string | null; result?: Record<string, unknown> | null; costModel?: string | null };

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const modelOf = (r: RunRow) => (r.costModel ?? (r.result?.costModel as string | undefined)) ?? null;

/** Lo que cuenta cada prueba para los topes (criterio prudente, el mismo que usa el servidor al ejecutar). */
export function countedUsd(r: RunRow): number {
  if (r.status === "running") return Number(r.planned_worst_usd) || 0;
  return (Number(r.cost_usd) || 0) * (modelOf(r) === V3_COST_MODEL ? 1 : 1.25);
}
export function conservativeSpent(rows: RunRow[]): number {
  return r6(rows.reduce((s, r) => s + countedUsd(r), 0));
}

export type RunSummary = {
  id: string | null;
  createdAt: string | null;
  completedAt: string | null;
  state: "completed" | "failed" | "running" | "interrupted";
  costUsd: number;
  reservedUsd: number;
  countedUsd: number;
  oldCostModel: boolean;
  score: { status: GlobalScore["status"]; score100: number | null; range: { min: number; max: number } | null; band: GlobalScore["band"]; confidence: number } | null;
  sections: { key: string; evaluable: boolean; level: number | null; points: number | null; max: number }[];
  excluded: string[];
  adjusted: string[];
  observationSaved: boolean;
  observationReused: boolean;
  phases: { phase: string; costUsd: number }[];
  note: string | null;
  /** Comparativa recalculada con la regla ACTUAL desde la evidencia guardada (no sobrescribe nada). */
  recalc: Recalc;
};

export type Recalc =
  | { available: false; reason: string }
  | {
      available: true;
      rules: string;
      rubricNote: string | null;
      global: { original: number | null; recalculated: number | null; status: GlobalScore["status"] };
      sections: { key: string; original: { level: number | null; points: number | null }; recalculated: { level: number | null; points: number | null }; reasons: string[] }[];
    };

/** Recalcula una prueba con la regla actual de niveles altos, solo desde su evidencia guardada. */
export function recalcFromEvidence(result: Record<string, unknown>): Recalc {
  const ev = result.evidence as { rubric?: string; rules?: string | null; sections?: SectionV3[] } | null | undefined;
  if (!ev || !Array.isArray(ev.sections) || !ev.sections.length) return { available: false, reason: "esta prueba no guardó la evidencia por criterio; no se puede recalcular sin inventar" };
  const quality = Number((result.images as { quality?: unknown } | undefined)?.quality);
  if (!Number.isFinite(quality)) return { available: false, reason: "falta la calidad de imagen guardada" };
  if (!String(ev.rubric ?? "").startsWith("borrador-2026-12-18")) return { available: false, reason: `escala ${ev.rubric ?? "desconocida"} no reconocida` };
  const applied = applyLevelEvidence(ev.sections, RUBRIC_VOLEA_CORTADA);
  const score = scoreGlobal(applied.sections, quality);
  const original = (result.score ?? null) as GlobalScore | null;
  return {
    available: true,
    rules: LEVEL_RULE_VERSION,
    rubricNote: ev.rubric === RUBRIC_VOLEA_CORTADA.version ? null : `evidencia obtenida con la escala ${ev.rubric}; regla aplicada con la escala ${RUBRIC_VOLEA_CORTADA.version}`,
    global: { original: original?.score100 ?? null, recalculated: score.score100, status: score.status },
    sections: score.sections.map((x) => {
      const o = original?.sections.find((y) => y.key === x.key);
      return { key: x.key, original: { level: o?.level ?? null, points: o?.points ?? null }, recalculated: { level: x.level, points: x.points }, reasons: applied.trace.filter((t) => t.section === x.key).map((t) => `${t.criterion}: ${t.from} → ${t.to} (${t.reasons.join("; ")})`) };
    }),
  };
}

export function summarizeRun(r: RunRow, now: Date): RunSummary {
  const res = (r.result ?? {}) as Record<string, unknown>;
  const score = (res.score ?? null) as GlobalScore | null;
  const age = r.created_at ? (now.getTime() - new Date(r.created_at).getTime()) / 60000 : 0;
  const state = r.status === "running" ? (age > V3_STALE_RUN_MINUTES ? "interrupted" : "running") : r.status === "completed" ? "completed" : "failed";
  const ledger = Array.isArray(res.ledger) ? (res.ledger as { phase?: string; costUsd?: number }[]) : [];
  return {
    id: r.id ?? null,
    createdAt: r.created_at ?? null,
    completedAt: r.completed_at ?? null,
    state,
    costUsd: r6(Number(r.cost_usd) || 0),
    reservedUsd: r6(Number(r.planned_worst_usd) || 0),
    countedUsd: r6(countedUsd(r)),
    oldCostModel: r.status !== "running" && modelOf(r) !== V3_COST_MODEL,
    score: score ? { status: score.status, score100: score.score100, range: score.range, band: score.band, confidence: score.confidence } : null,
    sections: (score?.sections ?? []).map((s) => ({ key: s.key, evaluable: s.evaluable, level: s.level, points: s.points, max: s.max })),
    excluded: Array.isArray(res.excluded) ? (res.excluded as string[]).slice(0, 20) : [],
    adjusted: Array.isArray(res.adjusted) ? (res.adjusted as string[]).slice(0, 20) : [],
    observationSaved: !!(res.observation && typeof (res.observation as { text?: unknown }).text === "string"),
    observationReused: res.observationReused === true,
    phases: ledger.map((c) => ({ phase: String(c.phase ?? ""), costUsd: r6(Number(c.costUsd) || 0) })).slice(0, 10),
    note: state === "interrupted" ? "sin cierre: se cuenta su reserva completa" : r.error ? String(r.error).slice(0, 300) : null,
    recalc: recalcFromEvidence(res),
  };
}

export type V3History = {
  runs: RunSummary[];
  stroke: { spentUsd: number; capUsd: number; remainingUsd: number };
  joint: { spentUsd: number; capUsd: number; remainingUsd: number };
  perRunCapUsd: number;
  /** Lo que puede reservar como mucho una nueva ejecución de este golpe ahora mismo. */
  nextRunMaxUsd: number;
};

export function buildHistory(strokeRows: RunRow[], allRows: RunRow[], now: Date): V3History {
  const stroke = conservativeSpent(strokeRows);
  const joint = conservativeSpent(allRows);
  const sRem = r6(Math.max(0, V3_STROKE_CUMULATIVE_CAP_USD - stroke));
  const jRem = r6(Math.max(0, V3_LAB_JOINT_CAP_USD - joint));
  const runs = [...strokeRows].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))).map((r) => summarizeRun(r, now));
  return { runs, stroke: { spentUsd: stroke, capUsd: V3_STROKE_CUMULATIVE_CAP_USD, remainingUsd: sRem }, joint: { spentUsd: joint, capUsd: V3_LAB_JOINT_CAP_USD, remainingUsd: jRem }, perRunCapUsd: V3_TRIAL_CAP_USD, nextRunMaxUsd: r6(Math.min(V3_TRIAL_CAP_USD, sRem, jRem)) };
}

import { describe, expect, it } from "vitest";
import { buildHistory, conservativeSpent, summarizeRun, type RunRow } from "./v3-history";

const NOW = new Date("2026-12-18T21:30:00Z");
const run = (o: Partial<RunRow>): RunRow => ({ id: "r", created_at: "2026-12-18T20:00:00Z", completed_at: null, status: "completed", cost_usd: 0, planned_worst_usd: 0.15, result: { costModel: "cache-write-aware-1" }, ...o });

describe("historial V3 (solo lectura) y saldo prudente", () => {
  it("cuenta: en curso o interrumpida → reserva completa; cálculo antiguo × 1,25; nuevo, su coste", () => {
    expect(conservativeSpent([run({ status: "running", planned_worst_usd: 0.19 })])).toBe(0.19);
    expect(conservativeSpent([run({ status: "failed", cost_usd: 0.043822, result: {} })])).toBe(0.054778);
    expect(conservativeSpent([run({ status: "failed", cost_usd: 0.1088 })])).toBe(0.1088);
  });
  it("una prueba que se quedó «en curso» sin cerrar (servidor cortado) aparece como interrumpida y cuenta su reserva", () => {
    const s = summarizeRun(run({ status: "running", planned_worst_usd: 0.19, created_at: "2026-12-18T21:00:00Z" }), NOW);
    expect(s.state).toBe("interrupted");
    expect(s.countedUsd).toBe(0.19);
    expect(s.note).toContain("reserva completa");
    expect(summarizeRun(run({ status: "running", created_at: "2026-12-18T21:25:00Z" }), NOW).state).toBe("running");
  });
  it("resumen sin textos del modelo ni imágenes: nota, apartados, excluidos, fases y si hay observación guardada", () => {
    const s = summarizeRun(
      run({
        status: "completed",
        cost_usd: 0.12,
        result: {
          costModel: "cache-write-aware-1",
          score: { status: "provisional", score100: 71.5, range: { min: 60, max: 80 }, band: "medium", confidence: 0.6, evaluatedWeight: 85, why: null, sections: [{ key: "impact_quality", max: 25, evaluable: true, level: 7.2, points: 18, coverage: 1, confidence: 0.7 }] },
          observation: { key: "k", text: "texto largo del modelo" },
          excluded: ["espera"],
          ledger: [{ phase: "observe", costUsd: 0.04, inputBound: 1 }],
        },
      }),
      NOW,
    );
    expect(s.score).toEqual({ status: "provisional", score100: 71.5, range: { min: 60, max: 80 }, band: "medium", confidence: 0.6 });
    expect(s.sections).toEqual([{ key: "impact_quality", evaluable: true, level: 7.2, points: 18, max: 25 }]);
    expect(s.observationSaved).toBe(true);
    expect(JSON.stringify(s)).not.toContain("texto largo del modelo");
    expect(s.phases).toEqual([{ phase: "observe", costUsd: 0.04 }]);
  });
  it("saldo: acumulado del golpe (0,30), conjunto (0,60) y máximo de la próxima ejecución (≤ 0,19)", () => {
    const stroke = [run({ status: "failed", cost_usd: 0.043822, result: {} }), run({ status: "failed", cost_usd: 0.1088 })];
    const other = [run({ status: "running", planned_worst_usd: 0.19, created_at: "2026-12-18T21:00:00Z" })];
    const h = buildHistory(stroke, [...stroke, ...other], NOW);
    expect(h.stroke).toEqual({ spentUsd: 0.163578, capUsd: 0.3, remainingUsd: 0.136422 });
    expect(h.joint.spentUsd).toBe(0.353578);
    expect(h.joint.remainingUsd).toBe(0.246422);
    expect(h.nextRunMaxUsd).toBe(0.136422);
    expect(h.runs.length).toBe(2);
  });
});

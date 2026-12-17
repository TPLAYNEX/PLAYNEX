import { describe, expect, it } from "vitest";
import { labCalibration, pointsTo10 } from "./lab-stats";

describe("calibración frente a entrenadores", () => {
  it("diferencias, error medio, tendencia y consistencia", () => {
    const rows = [
      { id: "a", label: "A1", config: "A", scores: { impact_quality: 7, kinetic_chain: 8 }, total100: 75.5 },
      { id: "b", label: "A2", config: "A", scores: { impact_quality: 8, kinetic_chain: 7 }, total100: 79.5 },
    ];
    const c = labCalibration(rows, [{ scores: { impact_quality: 8, kinetic_chain: 8 } }])!;
    expect(c.per[0]!.diffs.impact_quality).toBe(-1);
    expect(c.bySection.impact_quality).toEqual({ mae: 0.5, bias: -0.5 });
    expect(c.mae).toBe(0.5);
    expect(c.bias).toBe(-0.5);
    expect(c.consistency[0]).toEqual({ config: "A", n: 2, sd: 2.83 });
  });
  it("sin referencias no hay calibración; los puntos se pasan a /10", () => {
    expect(labCalibration([], [])).toBeNull();
    expect(pointsTo10("impact_quality", 17.5)).toBe(7);
  });
});

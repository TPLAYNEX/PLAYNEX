import { describe, expect, it } from "vitest";
import { bodySide, needsStrokeWarning, sideOfStroke, strokeIdentity } from "./stroke-identity";

describe("identificación del golpe", () => {
  it("deduce el lado de ejecución del golpe seleccionado", () => {
    expect(sideOfStroke("volea_cortada_derecha")).toBe("forehand");
    expect(sideOfStroke("volea_cortada_reves")).toBe("backhand");
    expect(sideOfStroke("bandeja")).toBeNull();
  });

  it("lado del cuerpo: diestro de revés golpea por la izquierda; zurdo de derecha, por la izquierda", () => {
    expect(bodySide("right", "backhand")).toBe("left");
    expect(bodySide("left", "forehand")).toBe("left");
    expect(bodySide("right", "forehand")).toBe("right");
  });

  it("caso real (17-12-2026): revés seleccionado, diestro, la IA lo ve incompatible → advertencia", () => {
    const s = strokeIdentity({ selected: "volea_cortada_reves", laterality: "right", review: { stroke_check: { verdict: "incompatible", seen_stroke: "volea cortada de derecha", seen_side: "forehand" }, laterality_seen: "right" }, profile: "Volea cortada de revés" });
    expect(s.issues).toEqual(["stroke_incompatible", "side_mismatch"]);
    expect(needsStrokeWarning(s)).toBe(true);
    expect(s.bodySideSelected).toBe("left");
    expect(s.bodySideSeen).toBe("right");
    expect(s.selected).toBe("volea_cortada_reves"); // nunca se cambia la selección
  });

  it("sin discrepancias no avisa; un golpe solo poco claro tampoco bloquea", () => {
    expect(needsStrokeWarning(strokeIdentity({ selected: "volea_cortada_derecha", laterality: "left", review: { stroke_check: { verdict: "compatible", seen_side: "forehand" }, laterality_seen: "left" }, profile: null }))).toBe(false);
    expect(needsStrokeWarning(strokeIdentity({ selected: "volea_cortada_derecha", laterality: "left", review: { stroke_check: { verdict: "unclear" } }, profile: null }))).toBe(false);
  });

  it("evaluaciones V1 (sin golpe visto) avisan solo por el veredicto o la mano", () => {
    const s = strokeIdentity({ selected: "volea_cortada_reves", laterality: "right", review: { stroke_check: { verdict: "incompatible" }, hand: "left" }, profile: null });
    expect(s.issues).toEqual(["stroke_incompatible", "hand_mismatch"]);
  });
});

import { describe, expect, it } from "vitest";
import { evaluateBiomech, measureStroke, type BiomechConfig } from "./biomech";
import {
  cameraPosition,
  cameraSide,
  checkStroke,
  executionBodySide,
  parsePerspective,
  perspectiveLimits,
  strokeCode,
  VARIANTS,
  variantNeeds,
} from "./capture-plan";
import { STROKE_CODES } from "./strokes";
import type { Landmark, PoseFrame } from "./metrics";

describe("catálogo de golpes", () => {
  it("25 variantes que cubren exactamente los 36 golpes del motor", () => {
    expect(VARIANTS.length).toBe(25);
    const codes = VARIANTS.flatMap((v) => v.strokes.map((s) => s.stroke)).sort();
    expect(codes).toEqual([...STROKE_CODES].sort());
  });

  it("derecha/revés y abierta/cerrada solo donde hace falta", () => {
    expect(variantNeeds(12)).toEqual({ side: true, kind: false });
    expect(variantNeeds(8)).toEqual({ side: true, kind: true });
    expect(variantNeeds(22)).toEqual({ side: false, kind: false });
    expect(strokeCode(12, "backhand")).toBe("volea_cortada_reves");
    expect(strokeCode(12, null)).toBeNull();
    expect(strokeCode(8, "forehand", "closed")).toBe("doble_pared_cerrada_derecha");
    expect(strokeCode(2, null)).toBe("derecha_plana");
  });
});

describe("perspectiva y lado de la cámara", () => {
  it("lee la perspectiva de la guía", () => {
    expect(parsePerspective("90° lado de golpeo")).toMatchObject({ deg: 90, sideRule: "execution" });
    expect(parsePerspective("135° dominante")).toMatchObject({ deg: 135, sideRule: "dominant" });
    expect(parsePerspective("60–90° lado de golpeo").deg).toBe(90);
    expect(parsePerspective("45° frontal oblicua").deg).toBe(45);
  });

  it("lado de ejecución ≠ lado dominante: el revés de un diestro se ve por su izquierda", () => {
    const p = parsePerspective("90° lado de golpeo");
    expect(cameraSide(p, "right", "forehand")).toBe("right");
    expect(cameraSide(p, "right", "backhand")).toBe("left");
    expect(cameraSide(p, "left", "forehand")).toBe("left");
    expect(cameraSide(p, "left", "backhand")).toBe("right");
    expect(cameraSide(parsePerspective("135° dominante"), "left", "backhand")).toBe("left");
    expect(executionBodySide("left", "backhand")).toBe("right");
  });

  it("dibujo: 0° delante, 90° al lado y 180° detrás", () => {
    expect(cameraPosition(0, null, 4)).toEqual({ x: 0, y: -4 });
    expect(cameraPosition(90, "left", 4)).toEqual({ x: -4, y: 0 });
    expect(cameraPosition(180, null, 4)).toEqual({ x: 0, y: 4 });
  });

  it("desde delante no se ve la trayectoria de la pala", () => {
    expect(perspectiveLimits(["racket_path_deg", "knee_flex_load"], 0)).toEqual({ none: ["racket_path_deg"], limited: ["knee_flex_load"] });
    expect(perspectiveLimits(["racket_path_deg", "knee_flex_load"], 90)).toEqual({ none: [], limited: [] });
  });
});

describe("comprobación del golpe elegido (sin probabilidades inventadas)", () => {
  it("dos evidencias en contra → pedir confirmación", () => {
    const r = checkStroke({ stroke: "volea_cortada_derecha", laterality: "left", hittingArm: "right", side3d: "backhand", overheadSeen: false });
    expect(r.status).toBe("incompatible");
    expect(r.evidence).toEqual(["arm", "side"]);
  });
  it("una sola evidencia o sin datos → se mantiene la selección sin verificar", () => {
    expect(checkStroke({ stroke: "volea_cortada_derecha", laterality: "left", hittingArm: "left", side3d: "backhand", overheadSeen: null }).status).toBe("unverified");
    expect(checkStroke({ stroke: "bandeja", laterality: "right", hittingArm: null, side3d: null, overheadSeen: null }).status).toBe("unverified");
  });
  it("coincidencias sin evidencias en contra → compatible", () => {
    expect(checkStroke({ stroke: "remate_liftado", laterality: "right", hittingArm: "right", side3d: null, overheadSeen: true }).status).toBe("compatible");
  });
});

// Golpe sintético sencillo para comprobar que la selección cambia de verdad lo que usa el motor
function frames(): PoseFrame[] {
  return Array.from({ length: 61 }, (_, i) => {
    const t = i / 30;
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0.99 }));
    const s = (k: number, x: number, y: number) => (lm[k] = { x: x / 1000, y: y / 1000, v: 0.99 });
    const d = 60 + 40 * Math.sin(t);
    s(23, 460, 600); s(24, 540, 600); s(25, 460 + d, 750); s(26, 540 + d, 750); s(27, 460, 900); s(28, 540, 900);
    s(11, 460, 400); s(12, 540, 400); s(0, 500, 330); s(13, 420, 500); s(15, 420, 580);
    s(14, 600, 520);
    const a = -1 + 2 * (1 / (1 + Math.exp(-(t - 1.2) / 0.05)));
    s(16, 600 + 110 * Math.cos(a), 520 + 110 * Math.sin(a));
    return { t, lm };
  });
}
const cfg: BiomechConfig = {
  version: "t",
  status: "provisional",
  margins: { knee_flex_load: 10, elbow_flex_contact: 10, racket_path_deg: 15 },
  weights: { a: { chain: 25, impact: 35, ranges: 15, prep: 15, finish: 10 }, b: { chain: 15, impact: 40, ranges: 10, prep: 20, finish: 15 } },
  strokes: {
    volea_cortada_derecha: { family: "rotational", weightsGroup: "a", variables: [{ code: "knee_flex_load", phase: "load", preferred: [10, 45], essential: true }, { code: "racket_path_deg", phase: "acceleration", preferred: [-45, -5] }] },
    volea_bloqueo_derecha: { family: "stabilizing", weightsGroup: "b", variables: [{ code: "knee_flex_load", phase: "load", preferred: [15, 50], essential: true }, { code: "racket_path_deg", phase: "acceleration", preferred: [-15, 15] }] },
  },
  rules: [{ code: "armado", label: "Armado insuficiente", signals: ["short_backswing", "poor_coordination"], minEvidence: 1, correction: "", families: ["rotational"] }],
  thresholds: { armDependenceRatio: 0.15, shortBackswingArm: 99, instabilityLeg: 0.12, poorCoordination: 50, legExtensionDeg: 5, abruptFinishS: 0.08 },
};

describe("la selección está conectada al motor", () => {
  const m = measureStroke(frames(), { index: 36, t: 1.2, arm: "right", peakSpeed: 0 }, 1000, 1000);
  const interp = { impact: 7, prep: 7, finish: 7 };

  it("cambiar de golpe cambia rangos, reglas y ponderaciones", () => {
    const a = evaluateBiomech(m, "volea_cortada_derecha", cfg, { interpretation: interp });
    const b = evaluateBiomech(m, "volea_bloqueo_derecha", cfg, { interpretation: interp });
    expect(a.variables.find((v) => v.code === "knee_flex_load")!.preferred).toEqual([10, 45]);
    expect(b.variables.find((v) => v.code === "knee_flex_load")!.preferred).toEqual([15, 50]);
    expect(a.rules.map((r) => r.code)).toEqual(["armado"]);
    expect(b.rules).toEqual([]); // la regla no es de la familia estabilizadora
    expect(a.family).toBe("rotational");
    expect(b.family).toBe("stabilizing");
  });

  it("cambiar de perspectiva cambia las variables evaluables y la confianza", () => {
    const side = evaluateBiomech(m, "volea_cortada_derecha", cfg, { interpretation: interp, perspectiveDeg: 90, optimalDeg: 90 });
    const front = evaluateBiomech(m, "volea_cortada_derecha", cfg, { interpretation: interp, perspectiveDeg: 0, optimalDeg: 90 });
    expect(side.variables.find((v) => v.code === "racket_path_deg")!.zone).not.toBe("not_evaluable");
    expect(front.variables.find((v) => v.code === "racket_path_deg")!.zone).toBe("not_evaluable");
    expect(front.variables.find((v) => v.code === "knee_flex_load")!.margin).toBe(15);
    expect(front.confidence).toBeLessThan(side.confidence);
  });
});

import { describe, expect, it } from "vitest";
import {
  angleSeries,
  classifyZone,
  evaluateBiomech,
  familyScore,
  measureStroke,
  oneEuroFilter,
  validateBiomechConfig,
  type BiomechConfig,
  type VariableSpec,
} from "./biomech";
import type { Landmark, PoseFrame } from "./metrics";

/**
 * Golpe sintético (1000 × 1000 px, 30 fps): carga de rodillas a 40° y extensión a 20° en el impacto
 * (1,2 s); pelvis (pico 0,95 s) → tronco (1,05 s) → codo y muñeca (1,2 s); codo de 90° a ≈ 20°.
 * Así se conocen de antemano los valores correctos.
 */
const sig = (x: number) => 1 / (1 + Math.exp(-x));
function synthStroke(opts: { arm?: "left" | "right"; hideAnkles?: boolean } = {}): PoseFrame[] {
  const frames: PoseFrame[] = [];
  const mirror = opts.arm === "left";
  for (let i = 0; i <= 60; i++) {
    const t = i / 30;
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0.99 }));
    // Zurdo = imagen espejo con los lados del cuerpo intercambiados (su brazo de golpeo es el izquierdo)
    const swap: Record<number, number> = { 11: 12, 12: 11, 13: 14, 14: 13, 15: 16, 16: 15, 23: 24, 24: 23, 25: 26, 26: 25, 27: 28, 28: 27 };
    const set = (k: number, x: number, y: number, v = 0.99) => (lm[mirror ? (swap[k] ?? k) : k] = { x: (mirror ? 1000 - x : x) / 1000, y: y / 1000, v });
    const pel = 30 * sig((t - 0.95) / 0.05);
    const tr = 40 * sig((t - 1.05) / 0.05);
    // Rodillas: 40° de 0,4 a 0,8 s, luego se estiran hasta 20° en 1,2 s
    const flex = t < 0.8 ? 40 : t < 1.2 ? 40 - ((t - 0.8) / 0.4) * 20 : 20;
    const th = ((180 - flex) * Math.PI) / 180;
    const c = 150;
    const d = c * Math.sqrt((1 + Math.cos(th)) / (1 - Math.cos(th)));
    for (const [hipK, kneeK, ankK, hx] of [[23, 25, 27, 460], [24, 26, 28, 540]] as const) {
      const hipX = hx + pel;
      set(hipK, hipX, 600);
      set(kneeK, hipX + d, 750);
      set(ankK, hipX, 900, opts.hideAnkles ? 0.1 : 0.99);
    }
    set(11, 460 + tr, 400);
    set(12, 540 + tr, 400);
    set(0, 500 + tr, 330);
    // Brazo derecho: hombro → codo abajo-delante; la muñeca gira alrededor del codo
    const sx = 540 + tr;
    const ex = sx + 60, ey = 520;
    const elbowFlex = 90 - 70 * sig((t - 1.12) / 0.04);
    set(12, sx, 400);
    set(14, ex, ey);
    const ux = (ex - sx) / Math.hypot(ex - sx, ey - 400), uy = (ey - 400) / Math.hypot(ex - sx, ey - 400);
    const ang = Math.atan2(uy, ux) - (elbowFlex * Math.PI) / 180;
    set(16, ex + 110 * Math.cos(ang), ey + 110 * Math.sin(ang));
    // Brazo izquierdo quieto
    set(13, 420 + tr, 500);
    set(15, 420 + tr, 580);
    frames.push({ t: Math.round(t * 1000) / 1000, lm });
  }
  return frames;
}

const cfg: BiomechConfig = {
  version: "test-1",
  status: "provisional",
  margins: { knee_flex_load: 10, elbow_flex_backswing: 10, elbow_flex_contact: 10, racket_path_deg: 15, arm_elevation_backswing: 15, trunk_lean_contact: 10 },
  weights: { test: { chain: 35, impact: 25, ranges: 20, prep: 10, finish: 10 } },
  strokes: {
    remate_liftado: {
      family: "explosive",
      weightsGroup: "test",
      variables: [
        { code: "knee_flex_load", phase: "load", preferred: [20, 60], tolerance: [10, 80], essential: true },
        { code: "elbow_flex_contact", phase: "impact", preferred: [5, 35], essential: true },
      ],
    },
  },
  rules: [{ code: "arm_dependence", label: "Dependencia del brazo", signals: ["arm_dependence", "poor_coordination", "no_leg_extension"], minEvidence: 2, correction: "Iniciar con piernas y tronco" }],
  thresholds: { armDependenceRatio: 0.15, shortBackswingArm: 0.6, instabilityLeg: 0.12, poorCoordination: 50, legExtensionDeg: 5, abruptFinishS: 0.08 },
};

describe("motor de medición", () => {
  const frames = synthStroke();
  const contact = { index: 36, t: 1.2, arm: "right" as const, peakSpeed: 10 };
  const m = measureStroke(frames, contact, 1000, 1000);
  const val = (c: string) => m.values.find((v) => v.code === c)!;

  it("mide la flexión de rodilla en la carga y la extensión al impactar", () => {
    expect(val("knee_flex_load").kind).toBe("measured");
    expect(Math.abs(val("knee_flex_load").value! - 40)).toBeLessThan(4);
    expect(m.normalized.kneeExtensionDeg!).toBeGreaterThan(12);
  });

  it("mide el codo en el contacto estimado y no inventa la altura de la pala", () => {
    // En 1,2 s el codo sintético está en 90 − 70·σ(2) ≈ 28°
    expect(Math.abs(val("elbow_flex_contact").value! - 28.3)).toBeLessThan(5);
    expect(val("racket_height_ratio").kind).toBe("not_evaluable");
    expect(val("racket_path_deg").kind).toBe("estimated");
  });

  it("segmenta las fases y ordena la coordinación (pelvis → tronco → muñeca)", () => {
    expect(m.phases.impact).toBe(1.2);
    expect(m.phases.load! < m.phases.impact).toBe(true);
    expect(m.coordination.peaks.pelvis! < m.coordination.peaks.trunk!).toBe(true);
    expect(m.coordination.orderScore).toBe(100);
    expect(m.fps).toBe(30);
  });

  it("lateralidad: un zurdo (imagen espejo) da las mismas medidas", () => {
    const ml = measureStroke(synthStroke({ arm: "left" }), { ...contact, arm: "left" }, 1000, 1000);
    const a = ml.values.find((v) => v.code === "elbow_flex_contact")!.value!;
    expect(Math.abs(a - val("elbow_flex_contact").value!)).toBeLessThan(0.5);
    expect(ml.arm).toBe("left");
  });

  it("si faltan articulaciones esenciales no hay nota global", () => {
    const mm = measureStroke(synthStroke({ hideAnkles: true }), contact, 1000, 1000);
    expect(mm.values.find((v) => v.code === "knee_flex_load")!.kind).toBe("not_evaluable");
    const r = evaluateBiomech(mm, "remate_liftado", cfg, { interpretation: { impact: 8, prep: 8, finish: 8 } });
    expect(r.score).toBeNull();
    expect(r.classification).toBe("not_evaluable");
    expect(r.missingEssential.join()).toBe("knee_flex_load");
  });

  it("puntúa con la confianza separada y sin golpe configurado no evalúa", () => {
    const r = evaluateBiomech(m, "remate_liftado", cfg, { interpretation: { impact: 8, prep: 8, finish: 9 }, perspective: "optimal", identification: 0.9 });
    expect(r.score).not.toBeNull();
    expect(r.confidence).toBeGreaterThan(0);
    expect(r.confidence).toBeLessThanOrEqual(1);
    expect(r.components.chain!.source).toBe("measured");
    expect(r.components.impact!.source).toBe("interpretation");
    expect(evaluateBiomech(m, "golpe_desconocido", cfg).classification).toBe("not_evaluable");
  });
});

describe("motor biomecánico", () => {
  const spec: VariableSpec = { code: "knee_flex_load", phase: "load", preferred: [20, 60], tolerance: [10, 80] };

  it("tiene en cuenta la incertidumbre: 65° ± 10° no es una desviación", () => {
    expect(classifyZone(65, spec, 10)).toBe("preferred");
    expect(classifyZone(85, spec, 10)).toBe("tolerance");
    expect(classifyZone(95, spec, 10)).toBe("review");
    expect(classifyZone(75, { ...spec, tolerance: null }, 10)).toBe("review");
    expect(classifyZone(null, spec, 10)).toBe("not_evaluable");
  });

  it("puntuación del ejemplo del documento 03 (remate): 83,25", () => {
    const c = { chain: { value: 90, source: "measured" as const }, impact: { value: 85, source: "interpretation" as const }, ranges: { value: 65, source: "measured" as const }, prep: { value: 85, source: "interpretation" as const }, finish: { value: 90, source: "interpretation" as const } };
    expect(familyScore(c, { chain: 35, impact: 25, ranges: 20, prep: 10, finish: 10 })).toBe(83.25);
    expect(familyScore({ chain: c.chain, ranges: c.ranges }, { chain: 35, impact: 25, ranges: 20, prep: 10, finish: 10 })).toBeNull();
  });

  it("un error solo se confirma con varias evidencias; con una, revisión", () => {
    const m = measureStroke(synthStroke(), { index: 36, t: 1.2, arm: "right", peakSpeed: 10 }, 1000, 1000);
    const one = { ...m, coordination: { ...m.coordination, trunkToWrist: 0.05 } };
    expect(evaluateBiomech(one, "remate_liftado", cfg).rules[0]!.status).toBe("review");
    const two = { ...one, coordination: { ...one.coordination, orderScore: 30 } };
    const r = evaluateBiomech(two, "remate_liftado", cfg);
    expect(r.rules[0]!.status).toBe("confirmed");
    expect(r.rules[0]!.evidence.length).toBe(2);
  });

  it("filtro temporal: quita el temblor pero conserva el movimiento rápido", () => {
    const noisy: PoseFrame[] = Array.from({ length: 30 }, (_, i) => ({ t: i / 30, lm: [{ x: 0.5 + (i % 2 ? 0.004 : -0.004), y: 0.5, v: 1 }] }));
    const out = oneEuroFilter(noisy);
    const amp = Math.max(...out.slice(10).map((f) => Math.abs(f.lm![0]!.x - 0.5)));
    expect(amp).toBeLessThan(0.004);
    const jump: PoseFrame[] = Array.from({ length: 30 }, (_, i) => ({ t: i / 30, lm: [{ x: i < 15 ? 0.2 : 0.8, y: 0.5, v: 1 }] }));
    expect(oneEuroFilter(jump)[20]!.lm![0]!.x).toBeGreaterThan(0.7);
  });

  it("valida la configuración (pesos que suman 100, tolerancia que contiene el preferente)", () => {
    expect(validateBiomechConfig(cfg)).toEqual([]);
    const bad = { ...cfg, weights: { test: { chain: 50, impact: 25, ranges: 20, prep: 10, finish: 10 } } };
    expect(validateBiomechConfig(bad).length).toBe(1);
  });
});

describe("evolución temporal", () => {
  it("da la flexión de rodilla y codo de cada fotograma", () => {
    const s = angleSeries(synthStroke(), 1000, 1000, "right");
    expect(s.length).toBe(61);
    expect(s[15]!.knee!).toBeGreaterThan(35);
    expect(s.some((x) => x.wristSpeed !== null)).toBe(true);
  });
});

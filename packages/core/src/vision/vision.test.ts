import { describe, expect, it } from "vitest";
import { angleAt, applyHomography, homography, percentile } from "./geometry";
import { evaluate, metricStatus, metricTarget, scoreValue, type MethodologyConfig } from "./methodology";
import { computeMetrics, LM, qualityReport, type Landmark, type PoseFrame } from "./metrics";
import { buildPlan, type Exercise } from "./training";

/** Jugador sintético de pie, visto desde detrás, con flexión y base que se pueden variar. */
function frame(t: number, opts: { kneeBend: number; stance: number; hipShift?: number; x?: number; y?: number }): PoseFrame {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0.95 }));
  const cx = opts.x ?? 0.5;
  const base = opts.y ?? 0.9;
  const set = (i: number, x: number, y: number) => (lm[i] = { x, y, v: 0.95 });
  const hipX = cx + (opts.hipShift ?? 0);
  set(LM.lShoulder, cx - 0.05, base - 0.45);
  set(LM.rShoulder, cx + 0.05, base - 0.45);
  set(LM.lHip, hipX - 0.03, base - 0.25);
  set(LM.rHip, hipX + 0.03, base - 0.25);
  // Rodilla adelantada en x para simular flexión (vista lateral equivalente)
  set(LM.lKnee, cx - opts.stance / 2 + opts.kneeBend, base - 0.12);
  set(LM.rKnee, cx + opts.stance / 2 + opts.kneeBend, base - 0.12);
  set(LM.lAnkle, cx - opts.stance / 2, base);
  set(LM.rAnkle, cx + opts.stance / 2, base);
  return { t, lm };
}

const config: MethodologyConfig = {
  areas: [
    { code: "biomecanica", name: "Biomecánica", weight: 1 },
    { code: "desplazamientos", name: "Desplazamientos", weight: 1 },
  ],
  indicators: [
    { code: "base", name: "Base de apoyo", area: "biomecanica", metric: "stance_width_ratio", scale: { type: "range", min: 1.3, max: 2, tolerance: 0.6 }, weight: 1, impact: 3, issue: "Base de apoyo estrecha", strength: "Buena base" },
    { code: "flex", name: "Flexión", area: "biomecanica", metric: "knee_flexion_p90", scale: { type: "higher", poor: 10, good: 30, excellent: 45 }, weight: 1, impact: 4, issue: "Piernas poco flexionadas", strength: "Buena flexión" },
    { code: "mov", name: "Movilidad", area: "desplazamientos", metric: "movement_m_per_min", scale: { type: "higher", poor: 10, good: 25, excellent: 40 }, weight: 1, impact: 3, issue: "Poca movilidad", strength: "Buena movilidad" },
  ],
  rules: { focusCount: 2, weeks: 2, reevaluateAfterDays: 14, strengthMin: 7.5, issueMax: 6 },
};

describe("geometría", () => {
  it("ángulos, percentiles y homografía", () => {
    expect(Math.round(angleAt({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }))).toBe(90);
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
    const h = homography(
      [{ x: 100, y: 400 }, { x: 500, y: 400 }, { x: 420, y: 200 }, { x: 180, y: 200 }],
      [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
    )!;
    const p = applyHomography(h, { x: 420, y: 200 });
    expect(Math.round(p.x * 100) / 100).toBe(10);
    expect(Math.round(p.y * 100) / 100).toBe(10);
  });
});

describe("métricas", () => {
  it("sin calibración, desplazamientos no evaluables; desde detrás, base medida", () => {
    const frames = Array.from({ length: 60 }, (_, i) => frame(i / 10, { kneeBend: 0.02, stance: 0.16 }));
    const m = computeMetrics(frames, { width: 1920, height: 1080, view: "back" });
    const by = (c: string) => m.find((x) => x.code === c)!;
    expect(by("stance_width_ratio").kind).toBe("measured");
    expect(by("stance_width_ratio").value).toBe(1.6);
    expect(by("knee_flexion_p90").kind).toBe("estimated");
    expect(by("movement_m_per_min").kind).toBe("not_evaluable");
    expect(by("movement_m_per_min").value).toBeNull();
  });
  it("vista lateral: la base no se puede medir", () => {
    const frames = Array.from({ length: 30 }, (_, i) => frame(i / 10, { kneeBend: 0.02, stance: 0.16 }));
    const m = computeMetrics(frames, { width: 1920, height: 1080, view: "side" });
    expect(m.find((x) => x.code === "stance_width_ratio")!.kind).toBe("not_evaluable");
    expect(m.find((x) => x.code === "knee_flexion_p90")!.kind).toBe("measured");
  });
  it("con la pista calibrada mide metros recorridos", () => {
    // El jugador cruza la media pista (10 m) en 10 s, de izquierda a derecha
    const frames = Array.from({ length: 101 }, (_, i) => frame(i / 10, { kneeBend: 0.02, stance: 0.1, x: 0.1 + (0.8 * i) / 100, y: 0.9 }));
    const corners = [{ x: 0.1, y: 0.9 }, { x: 0.9, y: 0.9 }, { x: 0.9, y: 0.4 }, { x: 0.1, y: 0.4 }] as const;
    const m = computeMetrics(frames, { width: 1000, height: 1000, view: "back", calibration: { corners: [...corners] as never } });
    const mov = m.find((x) => x.code === "movement_m_per_min")!;
    expect(mov.kind).toBe("measured");
    expect(Math.round(mov.value! / 10)).toBe(6); // ~60 m/min
  });
  it("control de calidad: sin jugador no sirve", () => {
    const q = qualityReport(Array.from({ length: 50 }, (_, i) => ({ t: i / 10, lm: null })), 1920, 1080, 5);
    expect(q.usable).toBe(false);
    expect(q.problems).toContain("no_player");
  });
  it("control de calidad: sin duración ni calidad mínimas (solo avisos)", () => {
    const q = qualityReport([frame(0, { kneeBend: 0.02, stance: 0.1 }), frame(0.1, { kneeBend: 0.02, stance: 0.1 })], 320, 240, 0.2);
    expect(q.usable).toBe(true);
    expect(q.problems).toContain("low_resolution");
    expect(q.problems.includes("too_short")).toBe(false);
  });
});

describe("evaluación y entrenamiento", () => {
  it("puntúa con la escala y no cuenta lo no evaluable", () => {
    // Escala exigente: «bien» = 6, «excelente» = 9 y el 10 solo pasándolo con margen
    expect(scoreValue(30, { type: "higher", poor: 10, good: 30, excellent: 45 })).toBe(6);
    expect(scoreValue(45, { type: "higher", poor: 10, good: 30, excellent: 45 })).toBe(9);
    expect(scoreValue(60, { type: "higher", poor: 10, good: 30, excellent: 45 })).toBe(10);
    expect(scoreValue(1.65, { type: "range", min: 1.3, max: 2, tolerance: 0.6 })).toBe(10);
    expect(scoreValue(1.3, { type: "range", min: 1.3, max: 2, tolerance: 0.6 })).toBe(9);
    expect(scoreValue(0.04, { type: "lower", excellent: 0.05, good: 0.12, poor: 0.3 })).toBeGreaterThan(9);
    const e = evaluate(
      [
        { code: "stance_width_ratio", value: 1.6, unit: "×", kind: "measured", confidence: 1, frames: 100 },
        { code: "knee_flexion_p90", value: 12, unit: "°", kind: "measured", confidence: 1, frames: 100 },
        { code: "movement_m_per_min", value: null, unit: "m/min", kind: "not_evaluable", confidence: 0, frames: 0 },
      ],
      config,
    );
    expect(e.areas.find((a) => a.code === "desplazamientos")!.score).toBeNull();
    expect(e.overall).toBe(e.areas.find((a) => a.code === "biomecanica")!.score);
    expect(e.issues.map((i) => i.indicator)).toEqual(["flex"]);
    expect(e.strengths.map((s) => s.indicator)).toEqual(["base"]);
  });
  it("lo estimado apenas puntúa y el 9–10 exige datos medidos", () => {
    const est = (value: number) => [
      { code: "stance_width_ratio", value: 1.65, unit: "×", kind: "estimated" as const, confidence: 0.9, frames: 100 },
      { code: "knee_flexion_p90", value, unit: "°", kind: "estimated" as const, confidence: 0.9, frames: 100 },
    ];
    // Solo estimados: aunque los valores sean perfectos, no pasa de 5 y no hay puntos fuertes
    const only = evaluate(est(60), config);
    expect(only.overall).toBe(5);
    expect(only.strengths).toEqual([]);
    // Un dato medido malo pesa mucho más que uno estimado bueno
    const mixed = evaluate(
      [
        { code: "stance_width_ratio", value: 1.65, unit: "×", kind: "estimated", confidence: 0.9, frames: 100 },
        { code: "knee_flexion_p90", value: 5, unit: "°", kind: "measured", confidence: 1, frames: 100 },
      ],
      config,
    );
    expect(mixed.overall!).toBeLessThan(4);
  });
  it("crea un plan con los ejercicios del foco y lo adapta tras reevaluar", () => {
    const lib: Exercise[] = [
      { id: "e1", code: "sombra_flexion", name: "Sombra con flexión", targets: ["flex"], level_min: 0, level_max: 7, min_age: 6, minutes: 15, difficulty: 2 },
      { id: "e2", code: "flexion_avanzada", name: "Flexión con carga", targets: ["flex"], level_min: 0, level_max: 7, min_age: 12, minutes: 15, difficulty: 4 },
    ];
    const metrics = (flex: number) => [
      { code: "stance_width_ratio", value: 1.6, unit: "×", kind: "measured" as const, confidence: 1, frames: 100 },
      { code: "knee_flexion_p90", value: flex, unit: "°", kind: "measured" as const, confidence: 1, frames: 100 },
    ];
    const player = { level: 3, age: 30, sessionsPerWeek: 2, sessionMinutes: 30 };
    const first = buildPlan({ evaluation: evaluate(metrics(12), config), config, library: lib, player });
    expect(first.focus.map((f) => f.indicator)).toEqual(["flex"]);
    expect(first.focus[0]!.targetValue).toBe("30 ° o más");
    expect(first.sessions).toHaveLength(4);
    expect(first.sessions[0]!.exercises.reduce((s, e) => s + e.minutes, 0)).toBe(30);

    const second = buildPlan({
      evaluation: evaluate(metrics(22), config),
      config,
      library: lib,
      player,
      previous: { focus: first.focus, exerciseIds: ["e1"], adherence: 1 },
    });
    expect(second.focus[0]!.decision).toBe("progress");
    const third = buildPlan({
      evaluation: evaluate(metrics(40), config),
      config,
      library: lib,
      player,
      previous: { focus: second.focus, exerciseIds: ["e1", "e2"], adherence: 1 },
    });
    expect(third.focus).toHaveLength(0); // objetivo conseguido y sin más errores
  });
});

describe("rango de cada dato", () => {
  it("dice qué es correcto, qué es ideal y dónde queda el valor", () => {
    const lower = { type: "lower" as const, excellent: 0.15, good: 0.3, poor: 0.6 };
    expect(metricTarget(lower)).toEqual({ correct: { max: 0.3 }, ideal: { max: 0.15 } });
    expect(metricStatus(0.1, lower)).toBe("ideal");
    expect(metricStatus(0.8, lower)).toBe("out");
    const range = { type: "range" as const, min: 100, max: 130, tolerance: 15 };
    expect(metricTarget(range)).toEqual({ correct: { min: 85, max: 145 }, ideal: { min: 100, max: 130 } });
  });
});

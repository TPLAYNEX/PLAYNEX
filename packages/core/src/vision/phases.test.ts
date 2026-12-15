import { describe, expect, it } from "vitest";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import { metricMoment, phaseMetrics, phasesOf } from "./phases";

/**
 * Jugador simulado de lado (vídeo de 1000×1000): hombros a y=0,3, cadera a y=0,5 (tronco = 200 px),
 * rodillas a 0,65 y tobillos a 0,8. El impacto es en t = 1 s con la muñeca derecha yendo hacia la derecha.
 */
function frame(t: number, o: { hipX: number; lAnkleX: number; rAnkleX: number; wristX: number; wristY?: number; feetY?: number }): PoseFrame {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 1 }));
  const fy = o.feetY ?? 0.8;
  lm[LM.lShoulder] = { x: o.hipX - 0.02, y: 0.3, v: 1 };
  lm[LM.rShoulder] = { x: o.hipX + 0.02, y: 0.3, v: 1 };
  lm[LM.lHip] = { x: o.hipX - 0.02, y: 0.5, v: 1 };
  lm[LM.rHip] = { x: o.hipX + 0.02, y: 0.5, v: 1 };
  lm[LM.lKnee] = { x: (o.hipX + o.lAnkleX) / 2 + 0.03, y: 0.65 + (fy - 0.8) / 2, v: 1 };
  lm[LM.rKnee] = { x: (o.hipX + o.rAnkleX) / 2 + 0.03, y: 0.65 + (fy - 0.8) / 2, v: 1 };
  lm[LM.lAnkle] = { x: o.lAnkleX, y: fy, v: 1 };
  lm[LM.rAnkle] = { x: o.rAnkleX, y: fy, v: 1 };
  lm[LM.rElbow] = { x: o.hipX + 0.08, y: 0.38, v: 1 };
  lm[LM.rWrist] = { x: o.wristX, y: o.wristY ?? 0.36, v: 1 };
  return { t, lm };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));

/** Vídeo de 2,4 s a 30 fps. Con paso: el pie derecho avanza 0,1 (½ tronco) entre 0,4 s y 1 s. */
function volley(withStep: boolean): PoseFrame[] {
  const frames: PoseFrame[] = [];
  for (let i = 0; i <= 72; i++) {
    const t = i / 30;
    const k = (t - 0.4) / 0.6;
    const step = withStep ? lerp(0, 0.1, k) : 0;
    // la muñeca va hacia la derecha alrededor del impacto y luego vuelve delante del cuerpo
    const wristX = t < 0.9 ? 0.52 : t < 1.15 ? 0.52 + (t - 0.9) * 0.6 : 0.55;
    const wristY = t > 1.4 ? 0.42 : 0.36;
    // tras golpear se recoloca: la cadera vuelve hacia atrás
    const back = t > 1.2 ? lerp(0, -0.06, (t - 1.2) / 0.6) : 0;
    frames.push(frame(t, { hipX: 0.5 + step / 2 + back, lAnkleX: 0.46 + back, rAnkleX: 0.54 + step + back, wristX, wristY }));
  }
  return frames;
}

const contact = { index: 30, t: 1, arm: "right" as const, peakSpeed: 5 };

describe("fases del golpe: antes, durante y después", () => {
  it("detecta el paso adelante de la volea (y que no lo ha dado)", () => {
    const con = phasesOf(volley(true), contact, 1000, 1000)!;
    const sin = phasesOf(volley(false), contact, 1000, 1000)!;
    expect(con.step).toBeGreaterThan(0.4); // ½ tronco de avance
    expect(sin.step).toBeLessThan(0.05);
    // con el paso, los apoyos están más abiertos en el impacto
    expect(con.stance!).toBeGreaterThan(sin.stance!);
  });

  it("mide la recuperación y la pala lista después del golpe", () => {
    const p = phasesOf(volley(true), contact, 1000, 1000)!;
    expect(p.recovery!).toBeGreaterThan(0.2);
    expect(p.ready).not.toBeNull();
    expect(p.ready!).toBeGreaterThan(0.15);
  });

  it("detecta el split-step (salto de ajuste con los dos pies)", () => {
    const frames = volley(false).map((f) => {
      // pequeño salto entre 0,35 y 0,45 s: los dos pies suben 0,04 (0,2 troncos)
      if (f.t >= 0.35 && f.t <= 0.45) {
        const lm = f.lm!.map((l) => ({ ...l }));
        lm[LM.lAnkle]!.y -= 0.04;
        lm[LM.rAnkle]!.y -= 0.04;
        return { t: f.t, lm };
      }
      return f;
    });
    expect(phasesOf(frames, contact, 1000, 1000)!.split!).toBeGreaterThan(0.15);
    expect(phasesOf(volley(false), contact, 1000, 1000)!.split!).toBeLessThan(0.05);
  });

  it("desde detrás no da lo que solo se ve de lado", () => {
    const back = phaseMetrics(volley(true), [contact], { width: 1000, height: 1000, view: "back" });
    expect(back.find((m) => m.code === "pre_step")!.kind).toBe("not_evaluable");
    expect(back.find((m) => m.code === "pre_knee_load")!.kind).toBe("estimated");
    const side = phaseMetrics(volley(true), [contact], { width: 1000, height: 1000, view: "side" });
    expect(side.find((m) => m.code === "pre_step")!.kind).toBe("measured");
    expect(side).toHaveLength(9);
  });

  it("sin golpes, nada es evaluable", () => {
    const none = phaseMetrics(volley(true), [], { width: 1000, height: 1000, view: "side" });
    expect(none.every((m) => m.kind === "not_evaluable")).toBe(true);
  });
});

describe("momento de cada medida", () => {
  it("agrupa antes, durante y después", () => {
    expect(metricMoment("pre_step")).toBe("before");
    expect(metricMoment("swing_preparation_s")).toBe("before");
    expect(metricMoment("contact_elbow_angle")).toBe("during");
    expect(metricMoment("swing_chain")).toBe("during");
    expect(metricMoment("post_recovery")).toBe("after");
    expect(metricMoment("swing_follow")).toBe("after");
    expect(metricMoment("knee_flexion_p90")).toBe("general");
    expect(metricMoment("ai_grip")).toBe("visual");
  });
});

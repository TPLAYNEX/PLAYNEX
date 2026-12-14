import { describe, expect, it } from "vitest";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import { findContacts } from "./strokes";
import { reliability } from "./methodology";
import { mergeTakeMetrics, positionScore, scoreBand, strokeScore, swingMetrics, VIEW_WEIGHT, wristPath } from "./swing";

/** Golpe: la muñeca va atrás (preparación), impacta rápido en t = 1 y termina hacia delante; la cadera avanza. */
function hit(): PoseFrame[] {
  const out: PoseFrame[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 10;
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0.95 }));
    const hipX = 0.5 + (t >= 0.5 && t <= 1.3 ? (t - 0.5) * 0.05 : t > 1.3 ? 0.04 : 0);
    const set = (k: number, x: number, y: number) => (lm[k] = { x, y, v: 0.95 });
    set(LM.nose, hipX, 0.25);
    set(LM.lShoulder, hipX - 0.06, 0.35);
    set(LM.rShoulder, hipX + 0.06, 0.35);
    set(LM.lHip, hipX - 0.04, 0.55);
    set(LM.rHip, hipX + 0.04, 0.55);
    set(LM.lAnkle, 0.44, 0.85);
    set(LM.rAnkle, 0.56, 0.85);
    // Muñeca: quieta, se va atrás (0,3–0,8 s), impacto en 1,0 s, terminación hasta 1,4 s
    let x = 0.6;
    if (t >= 0.3 && t <= 0.8) x = 0.6 - (t - 0.3) * 0.6; // hasta 0,3
    else if (t > 0.8 && t <= 1.0) x = t === 1.0 ? 0.75 : 0.3;
    else if (t > 1.0 && t <= 1.4) x = 0.75 + (t - 1.0) * 0.2;
    else if (t > 1.4) x = 0.83;
    set(LM.rWrist, x, 0.5);
    set(LM.rElbow, (hipX + 0.06 + x) / 2, 0.42);
    set(LM.lWrist, 0.4, 0.55);
    set(LM.lElbow, 0.42, 0.45);
    out.push({ t, lm });
  }
  return out;
}

describe("movimiento del golpe", () => {
  it("analiza preparación, velocidad, terminación y transferencia", () => {
    const frames = hit();
    const cs = findContacts(frames, 1000, 1000);
    expect(cs.length).toBe(1);
    const ms = swingMetrics(frames, cs, 1000, 1000);
    const get = (c: string) => ms.find((m) => m.code === c)!;
    expect(get("swing_preparation_s").value).toBeCloseTo(0.2, 2); // muñeca más atrás en 0,8 s
    expect(get("swing_speed").value).toBeGreaterThan(5);
    expect(get("swing_follow").value).toBeGreaterThan(0);
    expect(get("swing_transfer").value).toBeGreaterThan(0); // la cadera avanza hacia el golpe
    expect(get("swing_chain").value === null).toBe(false);
    expect(wristPath(frames, cs[0]!).some((p) => p.t === 0)).toBe(true);
  });
  it("las tomas se complementan con una media", () => {
    const m = (value: number | null, kind: "measured" | "estimated" | "not_evaluable", confidence = 1) => ({ code: "x", value, unit: "°", kind, confidence, frames: 1 });
    expect(mergeTakeMetrics([[m(30, "measured")], [m(60, "estimated")]])[0]!.value).toBe(40); // 30·2 + 60·1 / 3
    expect(mergeTakeMetrics([[m(null, "not_evaluable", 0)], [m(50, "estimated", 0.5)]])[0]!.value).toBe(50);
    expect(mergeTakeMetrics([[m(30, "measured")], [m(60, "estimated")]])[0]!.note).toBe("Media de 2 tomas");
  });
  it("en la nota conjunta la toma de lado pesa más", () => {
    const m = (value: number) => ({ code: "x", value, unit: "°", kind: "measured" as const, confidence: 1, frames: 1 });
    // lado (peso 2) = 30, espaldas (peso 1) = 60 → (30·2 + 60) / 3 = 40
    expect(mergeTakeMetrics([[m(30)], [m(60)]], [VIEW_WEIGHT.side!, VIEW_WEIGHT.back!])[0]!.value).toBe(40);
    // sin pesos, la media es la normal
    expect(mergeTakeMetrics([[m(30)], [m(60)]])[0]!.value).toBe(45);
  });
  it("fiabilidad según los parámetros medidos", () => {
    const ind = (score: number | null, confidence = 1) => ({ score, confidence });
    const twenty = (n: number, c = 1) => Array.from({ length: 20 }, (_, i) => ind(i < n ? 7 : null, c));
    expect(reliability({ indicators: twenty(20) as never }).pct).toBe(100);
    // solo 3 de 20 parámetros, con calidad media: fiabilidad baja (~13 %)
    expect(reliability({ indicators: twenty(3, 0.6) as never })).toEqual({ pct: 13, evaluated: 3, total: 20 });
    expect(reliability({ indicators: twenty(0) as never }).pct).toBe(0);
    // más parámetros → más fiabilidad
    expect(reliability({ indicators: twenty(12, 0.6) as never }).pct).toBeGreaterThan(reliability({ indicators: twenty(3, 0.6) as never }).pct);
  });
  it("sin golpes: no evaluable", () => {
    expect(swingMetrics([], [], 1000, 1000).every((m) => m.kind === "not_evaluable")).toBe(true);
  });
  it("nota de la posición y del golpe", () => {
    expect(positionScore([{ status: "ok" }, { status: "improve" }, { status: "info" }, { status: "ok" }, { status: "ok" }]).score).toBe(7.5);
    expect(positionScore([{ status: "info" }]).score).toBeNull();
    expect(strokeScore(6, 10, true)).toBe(7.6);
    expect(strokeScore(6, 10, false)).toBe(6);
    expect(strokeScore(null, 8, true)).toBe(8);
    expect(strokeScore(6, null, true)).toBe(6);
  });
});

describe("rúbrica de la nota del golpe", () => {
  it("1–4 muy mejorable, 5–6 aceptable, 7–8 bueno, 9–10 profesional", () => {
    expect(scoreBand(3.9)).toBe("improve");
    expect(scoreBand(4.99)).toBe("improve");
    expect(scoreBand(5)).toBe("acceptable");
    expect(scoreBand(6.8)).toBe("acceptable");
    expect(scoreBand(7)).toBe("good");
    expect(scoreBand(8.9)).toBe("good");
    expect(scoreBand(9)).toBe("pro");
    expect(scoreBand(10)).toBe("pro");
    expect(scoreBand(null)).toBe(null);
  });
});

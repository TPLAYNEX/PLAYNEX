import { describe, expect, it } from "vitest";
import { checkBody, guessView, motionBox, motionWindow, otherSide, strokeSide, withSide } from "./capture";
import type { PoseFrame } from "./metrics";

const body = (v = 0.9) => Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v }));
/** 33 puntos 3D: hombros a lo ancho (x) y la muñeca derecha en x. */
const world = (wristX: number, shoulderDz = 0) => {
  const w = Array.from({ length: 33 }, () => [0, 0, 0, 1]);
  w[11] = [-0.2, -0.5, shoulderDz, 1]; // hombro izquierdo
  w[12] = [0.2, -0.5, -shoulderDz, 1]; // hombro derecho
  w[0] = [0, -0.7, -0.1, 1]; // nariz hacia la cámara
  w[16] = [wristX, -0.3, -0.2, 1]; // muñeca derecha
  w[15] = [-wristX, -0.3, -0.2, 1]; // muñeca izquierda
  return w;
};

describe("captura del golpe", () => {
  it("encuentra el momento con más movimiento", () => {
    const e = Array.from({ length: 50 }, (_, i) => ({ t: i / 10, e: i === 30 ? 0.05 : 0.001 }));
    expect(motionWindow(e, { duration: 5 })).toEqual({ start: 1, end: 4.5, peak: 3 });
    expect(motionWindow(e.map((x) => ({ ...x, e: 0.0001 })), { duration: 5 })).toBeNull();
  });

  it("amplía la zona del movimiento para que quepa el cuerpo", () => {
    const grid = Array(64).fill(0);
    grid[3 * 8 + 3] = 1;
    const b = motionBox(grid, 8, 8);
    expect(b.w).toBeGreaterThan(0.125);
    expect(b.h).toBeGreaterThan(b.w);
  });

  it("el vídeo no es válido si no se ve al jugador o faltan articulaciones", () => {
    const c = { index: 5, t: 0.5, arm: "right" as const, peakSpeed: 5 };
    const ok: PoseFrame[] = Array.from({ length: 10 }, (_, i) => ({ t: i / 10, lm: body() }));
    expect(checkBody(ok, c).valid).toBe(true);
    const empty: PoseFrame[] = ok.map((f) => ({ ...f, lm: null }));
    expect(checkBody(empty, c)).toMatchObject({ valid: false, playerSeen: false });
    const noAnkles = ok.map((f) => ({ ...f, lm: f.lm!.map((p, k) => (k === 27 || k === 28 ? { ...p, v: 0.1 } : p)) }));
    const r = checkBody(noAnkles, c);
    expect(r.valid).toBe(false);
    expect(r.playerSeen).toBe(true);
    expect(r.missing.join(",")).toBe("ankles");
  });

  it("derecha y revés según la mano (diestro y zurdo)", () => {
    expect(strokeSide(world(0.5), "right")).toBe("forehand");
    expect(strokeSide(world(-0.5), "right")).toBe("backhand");
    // Zurdo: la muñeca izquierda en el lado izquierdo = derecha
    expect(strokeSide(world(0.5), "left")).toBe("forehand");
    expect(strokeSide(world(-0.5), "left")).toBe("backhand");
  });

  it("deduce el ángulo de la cámara y cambia el lado del golpe", () => {
    expect(guessView([world(0.3)])).toBe("front");
    expect(guessView([world(0.3, 0.4)])).toBe("side");
    expect(otherSide("volea_cortada_derecha")).toBe("volea_cortada_reves");
    expect(withSide("derecha_plana", "backhand")).toBe("reves_plano");
    expect(withSide("bandeja", "backhand")).toBe("bandeja");
  });
});

import { describe, expect, it } from "vitest";
import { planFrames } from "./frame-plan";

describe("fotogramas para la IA", () => {
  it("vídeo de 1,2 s a 30 FPS: solo originales, sin repetir, entre 16 y 24, con el impacto", () => {
    const p = planFrames({ duration: 1.2, fps: 30, impactT: 0.8 });
    expect(p.originals).toBe(36);
    const idx = p.frames.map((f) => f.index);
    expect(new Set(idx).size).toBe(idx.length);
    expect(idx.length).toBeGreaterThanOrEqual(16);
    expect(idx.length).toBeLessThanOrEqual(24);
    expect(Math.max(...idx)).toBeLessThan(36);
    expect(p.frames.filter((f) => f.impact).length).toBe(1);
    expect(p.frames.find((f) => f.impact)!.label).toBe("IMPACTO");
    // Todos los originales en ±0,15 s del impacto
    for (let i = 24 - 4; i <= 24 + 4; i++) expect(idx).toContain(i);
    // Fases completas: empieza en el principio del vídeo (no hay 1,2 s antes) y llega al final
    expect(idx[0]).toBe(0);
    expect(idx[idx.length - 1]).toBe(35);
  });

  it("nunca pide más fotogramas de los que tiene el vídeo", () => {
    const p = planFrames({ duration: 0.4, fps: 30, impactT: 0.2 });
    expect(p.originals).toBe(12);
    expect(p.frames.length).toBe(12);
  });

  it("vídeo largo: ventana alrededor del impacto y como máximo 24", () => {
    const p = planFrames({ duration: 6, fps: 60, impactT: 3 });
    expect(p.frames.length).toBe(24);
    expect(p.window.from).toBeCloseTo(1.8, 5);
    expect(p.window.to).toBeCloseTo(3.8, 5);
    const before = p.frames.filter((f) => f.rel < -0.15).length;
    const after = p.frames.filter((f) => f.rel > 0.15).length;
    expect(before).toBeGreaterThan(after);
    // más densidad cerca del impacto que en los extremos
    const near = p.frames.filter((f) => Math.abs(f.rel) <= 0.15).length;
    expect(near).toBe(9);
    expect(before).toBeGreaterThanOrEqual(7);
  });
});

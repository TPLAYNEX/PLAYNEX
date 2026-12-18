import { describe, expect, it } from "vitest";
import { imageTokens, planImages, playerBox, racketBox, seenSize, sheetCellSeen } from "./image-plan";
import { LM, type Landmark, type PoseFrame } from "./metrics";

// Jugador de pie en el centro de un vídeo vertical 4K, ocupando ~60 % del alto
function body(dx = 0): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
  const set = (i: number, x: number, y: number) => (lm[i] = { x: x + dx, y, v: 0.95 });
  set(LM.nose, 0.5, 0.25);
  set(LM.lShoulder, 0.44, 0.33);
  set(LM.rShoulder, 0.56, 0.33);
  set(LM.lElbow, 0.4, 0.42);
  set(LM.rElbow, 0.62, 0.42);
  set(LM.lWrist, 0.38, 0.5);
  set(LM.rWrist, 0.66, 0.36);
  set(LM.lHip, 0.46, 0.55);
  set(LM.rHip, 0.54, 0.55);
  set(LM.lKnee, 0.45, 0.7);
  set(LM.rKnee, 0.55, 0.7);
  set(LM.lAnkle, 0.45, 0.85);
  set(LM.rAnkle, 0.56, 0.85);
  return lm;
}
const pose: PoseFrame[] = Array.from({ length: 46 }, (_, i) => ({ t: i / 30, lm: body(i * 0.001) }));

describe("plan de imágenes V3", () => {
  it("misma regla de tokens que el laboratorio y nunca amplía imágenes pequeñas", () => {
    // Hoja vertical actual (4 × 3 celdas de 280 × 498): 2 × 3 bloques de 512 → 1.105 tokens
    expect(imageTokens(1120, 1494)).toBe(1105);
    expect(imageTokens(768, 1024)).toBe(765);
    expect(imageTokens(512, 512)).toBe(255);
    expect(seenSize(300, 400)).toEqual({ w: 300, h: 400 });
  });

  it("resolución efectiva actual: cada fotograma de la hoja se ve a ~192 × 341 px", () => {
    expect(sheetCellSeen(280, 498)).toEqual({ w: 192, h: 341 });
  });

  it("el recorte del jugador incluye la pala por encima de la cabeza y cabe en el vídeo", () => {
    const b = playerBox(body(), 2160, 3840)!;
    expect(b.y).toBeLessThan(0.25 * 3840 - 0.2 * 3840);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y + b.h).toBeLessThanOrEqual(3840);
    expect(b.x + b.w).toBeLessThanOrEqual(2160);
    // 3:4 salvo que el ancho del vídeo lo impida (nunca se corta el cuerpo para mantener la proporción)
    expect(b.w / b.h).toBeLessThanOrEqual(0.76);
  });

  it("la ampliación del impacto se centra en la muñeca de la mano de la pala", () => {
    const b = racketBox(body(), "right", 2160, 3840)!;
    expect(b.x).toBeLessThan(0.66 * 2160);
    expect(b.x + b.w).toBeGreaterThan(0.66 * 2160);
  });

  it("plan completo: 8 recortes + 3 ampliaciones; el jugador se ve mucho mayor que en las hojas", () => {
    const p = planImages({ pose, videoW: 2160, videoH: 3840, impactT: 1.03, hand: "right", duration: 1.52, overviewSheets: [{ w: 1120, h: 1494 }, { w: 1120, h: 1494 }] });
    expect(p.images.filter((i) => i.playerSeenPx !== null)).toHaveLength(8);
    expect(p.images.filter((i) => i.playerSeenPx === null)).toHaveLength(3);
    expect(p.missing).toEqual([]);
    expect(p.images[0]!.playerSeenPx!).toBeGreaterThan(341 * 2);
    expect(p.images.filter((i) => i.playerSeenPx !== null).every((i) => i.tokens === 765)).toBe(true);
    expect(p.totalTokens).toBe(2 * 1105 + 8 * 765 + 3 * 255);
  });

  it("no inventa fotogramas: fuera del vídeo o sin esqueleto quedan anotados", () => {
    const p = planImages({ pose: pose.map((f) => (f.t > 1.2 ? { ...f, lm: null } : f)), videoW: 2160, videoH: 3840, impactT: 1.03, hand: "right", duration: 1.52, overviewSheets: [] });
    expect(p.missing.some((m) => m.startsWith("recuperación"))).toBe(true);
    const early = planImages({ pose, videoW: 2160, videoH: 3840, impactT: 0.3, hand: "right", duration: 1.52, overviewSheets: [] });
    expect(early.missing.some((m) => m.includes("fuera del vídeo"))).toBe(true);
  });
});

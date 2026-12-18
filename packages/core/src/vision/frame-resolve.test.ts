import { describe, expect, it } from "vitest";
import { resolveFrames, type Probe } from "./frame-resolve";

/** Vídeo FALSO: fotogramas en los instantes dados; al buscar s se muestra el último fotograma con pts ≤ s. */
function video(pts: number[], hashOf: (i: number) => string = (i) => `h${i}`): { probe: Probe; seeks: number[] } {
  const seeks: number[] = [];
  return {
    seeks,
    probe: async (s) => {
      seeks.push(s);
      let i = 0;
      while (i + 1 < pts.length && pts[i + 1]! <= s + 1e-9) i++;
      return { mediaTime: pts[i]!, hash: hashOf(i) };
    },
  };
}
const frames = (fps: number, offset = 0, n = 90) => Array.from({ length: n }, (_, i) => Math.round((offset + i / fps) * 10000) / 10000);

describe("fotogramas reales distintos y ordenados", () => {
  it("caso real del zurdo: 0,667 y 0,700 caían en 0,682 → el segundo usa el fotograma vecino real, sin falsear", async () => {
    // Fotogramas cada ~41,7 ms con desfase: 0,682 es el único entre 0,667 y 0,700
    const v = video(frames(24, 0.682 - 16 / 24));
    const r = await resolveFrames([{ role: "antes del impacto", tAbs: 0.667 }, { role: "impacto", tAbs: 0.7 }], v.probe);
    expect(r[0]!.tObtained).toBeCloseTo(0.6403, 3);
    expect(r[1]!.tObtained).toBeCloseTo(0.682, 3);
    expect(r[0]!.tObtained! < r[1]!.tObtained!).toBe(true);
    expect(r.every((x) => x.excluded === null)).toBe(true);
  });
  it("si el pedido repite el anterior, busca hacia delante el siguiente fotograma distinto y lo marca como ajustado", async () => {
    const v = video([0, 0.68, 0.72, 0.76]);
    const r = await resolveFrames([{ role: "a", tAbs: 0.69 }, { role: "b", tAbs: 0.7 }, { role: "c", tAbs: 0.8 }], v.probe);
    expect(r[0]!.tObtained).toBe(0.68);
    expect(r[1]).toMatchObject({ tObtained: 0.72, adjusted: true, excluded: null });
    expect(r[2]!.tObtained).toBe(0.76);
  });
  it("sin fotograma distinto a ≤ 42 ms (o sin pasar el siguiente pedido) → se excluye", async () => {
    const v = video([0, 0.68, 0.8]);
    const r = await resolveFrames([{ role: "a", tAbs: 0.69 }, { role: "b", tAbs: 0.7 }], v.probe);
    expect(r[1]!.excluded).toContain("repite el fotograma anterior");
  });
  it("fotograma duplicado con otro tiempo pero mismos píxeles → también es duplicado", async () => {
    const v = video([0, 0.667, 0.7, 0.733], (i) => (i === 1 || i === 2 ? "igual" : `h${i}`));
    const r = await resolveFrames([{ role: "a", tAbs: 0.667 }, { role: "b", tAbs: 0.7 }], v.probe);
    expect(r[1]).toMatchObject({ tObtained: 0.733, adjusted: true });
  });
  it("las ampliaciones son otra serie: pueden compartir instante con el recorte del impacto", async () => {
    const v = video(frames(30));
    const r = await resolveFrames([{ role: "impacto", tAbs: 1 }, { role: "ampliación del impacto", tAbs: 1 }], v.probe);
    expect(r.every((x) => x.excluded === null && Math.abs(x.tObtained! - 1) < 0.02)).toBe(true);
  });
  it("si el navegador no da el tiempo real, se excluye (no se usa el tiempo pedido)", async () => {
    const r = await resolveFrames([{ role: "a", tAbs: 0.5 }], async () => ({ mediaTime: null, hash: null }));
    expect(r[0]!.excluded).toContain("no informa");
    expect(r[0]!.tObtained).toBe(null);
  });
});

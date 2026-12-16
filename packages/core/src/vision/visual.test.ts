import { describe, expect, it } from "vitest";
import type { AreaResult } from "./methodology";
import { applyMetricChecks, applyVisualAreas, parseVisualReview, visualCap, visualMetrics } from "./visual";

const answer = `Aquí va:
{"stroke_visible": true, "matches_stroke": true, "looks_like": "",
 "items": {"ai_grip": {"score": 4, "note": "Empuñadura de derecha cerrada, no continental"},
           "trunk": {"score": "3,5", "note": "Tronco hacia atrás al empezar"},
           "ai_shoulders": {"score": null, "note": "No se ve"},
           "ai_kinetic_chain": {"score": 12, "note": "…"}},
 "overall": 4.2, "summary": "Volea con muchos fallos"}`;

describe("revisión visual de la IA", () => {
  it("lee la respuesta aunque venga con texto alrededor y limpia las notas", () => {
    const r = parseVisualReview(answer)!;
    expect(r.items.ai_grip!.score).toBe(4);
    expect(r.items.ai_trunk!.score).toBe(3.5); // sin «ai_» y con coma decimal
    expect(r.items.ai_shoulders!.score).toBeNull();
    expect(r.items.ai_kinetic_chain!.score).toBe(10); // nunca más de 10
    expect(r.overall).toBe(4.2);
    expect(parseVisualReview("sin json")).toBeNull();
  });
  it("lo que no se ve no puntúa", () => {
    const ms = visualMetrics(parseVisualReview(answer)!);
    expect(ms.find((m) => m.code === "ai_shoulders")!.kind).toBe("not_evaluable");
    expect(ms.find((m) => m.code === "ai_finish")!.kind).toBe("not_evaluable");
    expect(ms.find((m) => m.code === "ai_grip")!.kind).toBe("measured");
  });
  it("la nota global no puede pasar de lo que se ve", () => {
    const r = parseVisualReview(answer)!;
    expect(visualCap(7.8, r)).toBe(4.7); // 4,2 + 0,5
    expect(visualCap(3, r)).toBe(3);
    expect(visualCap(7.8, { ...r, strokeVisible: false })).toBe(3);
    expect(visualCap(7.8, { ...r, matchesStroke: false })).toBe(4);
    expect(visualCap(7.8, null)).toBe(7.8);
  });
});

describe("apartados revisados por la IA", () => {
  it("mezcla 70 % IA y 30 % datos y recalcula la nota global", () => {
    const r = parseVisualReview('{"items": {}, "areas": {"tecnica": {"score": 4, "note": "pala muy atrás"}, "despues": {"score": null}}, "overall": 4}')!;
    const ev: { overall: number | null; areas: AreaResult[] } = {
      overall: 8,
      areas: [
        { code: "tecnica", name: "Técnica", score: 8, confidence: 1, evaluated: 2, total: 2 },
        { code: "despues", name: "Después", score: 6, confidence: 1, evaluated: 1, total: 3 },
      ],
    };
    const out = applyVisualAreas(ev, r, [{ code: "tecnica", weight: 1 }, { code: "despues", weight: 1 }]);
    expect(out.areas[0]!.score).toBe(5.2);
    expect(out.areas[0]!.ai?.note).toBe("pala muy atrás");
    expect(out.areas[1]!.score).toBe(6);
    expect(out.overall).toBe(5.6);
  });
});


describe("PuntoLab revisa cada dato", () => {
  it("descarta lo que no coincide con el vídeo y confirma lo que sí", () => {
    const r = parseVisualReview('{"items": {}, "checks": {"knee_flexion_p90": {"verdict": "wrong", "note": "rodillas casi rectas"}, "pre_step": {"verdict": "ok", "note": "da el paso"}, "x": {"verdict": "raro"}}}')!;
    const ms = [
      { code: "knee_flexion_p90", value: 40, unit: "°", kind: "measured" as const, confidence: 0.9, frames: 10 },
      { code: "pre_step", value: 1, unit: "", kind: "estimated" as const, confidence: 0.4, frames: 10 },
      { code: "trunk", value: 5, unit: "°", kind: "measured" as const, confidence: 0.9, frames: 10 },
    ];
    const out = applyMetricChecks(ms, r);
    expect(out[0]!.kind).toBe("not_evaluable");
    expect(out[0]!.value).toBeNull();
    expect(out[1]!.confidence).toBe(0.8);
    expect(out[2]).toEqual(ms[2]);
  });
});

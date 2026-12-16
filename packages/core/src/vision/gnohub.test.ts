import { describe, expect, it } from "vitest";
import { gnoEvaluation, gnoScore, parseGnoReview, sortGnoErrors } from "./gnohub";

const review = (ball: boolean) =>
  parseGnoReview(
    JSON.stringify({
      stroke: "volea_cortada_derecha",
      laterality: "left",
      capture: { view: "side", optimal: true, quality: "good", issues: [] },
      ball_visible: ball,
      phases: { preparation: { status: "ok", note: "split step", confidence: 0.8 }, backswing: { status: "error", note: "pala detrás de la cabeza", confidence: 0.9 } },
      segments: { elbow: { status: "not_evaluable", note: "tapado", confidence: 0 } },
      criteria: {
        preparation: { score: 6, confidence: 0.8 },
        placement: { score: 5, confidence: 0.7 },
        coordination: { score: 4, confidence: 0.6 },
        impact: { score: 5, confidence: 0.5 },
        finish: { score: "7,0", confidence: 0.7 },
        tactical: { score: 9, confidence: 0.9 },
      },
      errors: [
        { phase: "finish", observed: "no vuelve a la posición", influence: "low", confidence: 0.9 },
        { phase: "backswing", observed: "armado largo detrás de la cabeza", causes: ["falta de giro"], hypothesis: "copia el armado de fondo", influence: "high", confidence: 0.8 },
      ],
      strengths: [{ note: "buen split step", confidence: 0.7 }],
    }),
  )!;

describe("GNOHUB", () => {
  it("sin pelota no cuenta el objetivo táctico y renormaliza los pesos", () => {
    // (6·15 + 5·15 + 4·20 + 5·25 + 7·10) / 85 = 440 / 85
    expect(gnoScore(review(false))).toBe(5.18);
    // con pelota: (440 + 9·15) / 100
    expect(gnoScore(review(true))).toBe(5.75);
  });

  it("ordena los errores por influencia y confianza", () => {
    const e = sortGnoErrors(review(false).errors);
    expect(e[0]!.observed).toBe("armado largo detrás de la cabeza");
    expect(e[0]!.causes[0]).toBe("falta de giro");
  });

  it("la evaluación tiene un apartado por criterio y el táctico sin nota si no se ve la pelota", () => {
    const ev = gnoEvaluation(review(false));
    expect(ev.areas.length).toBe(6);
    expect(ev.areas.find((a) => a.code === "gno_tactical")!.score).toBeNull();
    expect(ev.issues[0]!.label).toBe("armado largo detrás de la cabeza");
    expect(ev.strengths[0]!.label).toBe("buen split step");
  });

  it("un criterio con poca confianza no puntúa y una respuesta sin JSON no vale", () => {
    const r = review(false);
    r.criteria.impact = { score: 1, confidence: 0.1, note: "" };
    expect(gnoScore(r)).toBe(5.25); // (90 + 75 + 80 + 70) / 60
    expect(parseGnoReview("sin json")).toBeNull();
  });
});

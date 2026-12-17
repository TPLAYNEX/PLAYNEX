import { describe, expect, it } from "vitest";
import { EVAL_SCHEMA, pointsEvaluation, pointsTotal, POINTS_MAX, toStoredReview, type OpenAiEval } from "./openai-eval";

const entry = (points: number | null, confidence = 0.8) => ({ points, confidence, justification: "j", evidence: [{ t: -0.3, observation: "o" }] });
const evalOf = (p: Partial<Record<keyof typeof POINTS_MAX, ReturnType<typeof entry>>>): OpenAiEval => ({
  stroke_check: { verdict: "compatible", evidence: [] },
  laterality_seen: "left",
  perspective_seen: "90",
  capture: { quality: "good", optimal: true, issues: [] },
  ball_visible: false,
  phases: {},
  segments: {},
  coordination: { note: "", confidence: 0.5 },
  points: {
    preparation_reading: entry(7),
    positioning_distance: entry(10),
    kinetic_chain: entry(15),
    impact_quality: entry(16),
    racket_path: entry(9),
    finish_recovery: entry(6),
    ...p,
  },
  errors: [
    { phase: "finish", segment: "none", at: 0.3, observed: "no recupera", causes: [], hypothesis: "", consequence: "", confidence: 0.9, influence: "low", correction: "", exercise: "" },
    { phase: "backswing", segment: "racket", at: -0.4, observed: "armado tardío", causes: ["giro tardío"], hypothesis: "", consequence: "", confidence: 0.8, influence: "high", correction: "", exercise: "" },
  ],
  strengths: [{ note: "buen split step", at: -0.9, confidence: 0.7 }],
  checks: [{ code: "knee_flex_load", verdict: "ok", note: "se ve" }],
  not_evaluable: [],
  summary: "s",
  overall_confidence: 0.7,
});

describe("evaluación de OpenAI", () => {
  it("los 6 apartados suman 100 puntos", () => {
    expect(Object.values(POINTS_MAX).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("el servidor suma y limita cada apartado a su máximo", () => {
    expect(pointsTotal(evalOf({}).points)).toMatchObject({ sum: 63, maxEvaluated: 100, score100: 63, partial: false });
    expect(pointsTotal(evalOf({ kinetic_chain: entry(40) }).points).byKey.kinetic_chain).toBe(25);
  });

  it("lo no evaluable no cuenta; con poco evaluable no hay nota", () => {
    const t = pointsTotal(evalOf({ racket_path: entry(null) }).points);
    expect(t.maxEvaluated).toBe(85);
    expect(t.partial).toBe(true);
    expect(t.score100).toBe(63.53); // 54 / 85
    const low = pointsTotal(evalOf({ kinetic_chain: entry(null), impact_quality: entry(null) }).points);
    expect(low.score100).toBeNull();
    expect(pointsTotal(evalOf({ impact_quality: entry(20, 0.1) }).points).byKey.impact_quality).toBeNull();
  });

  it("guarda la evaluación con los errores ordenados por influencia", () => {
    const s = toStoredReview(evalOf({}));
    const ev = pointsEvaluation(s);
    expect(ev.overall).toBe(6.3);
    expect(ev.areas.length).toBe(6);
    expect(ev.issues[0]!.label).toBe("armado tardío");
    expect(s.gno.errors[0]!.segment).toBeNull();
    expect(s.checks.knee_flex_load!.verdict).toBe("ok");
  });

  it("el esquema es estricto: todo obligatorio y sin propiedades extra", () => {
    expect(EVAL_SCHEMA.additionalProperties).toBe(false);
    expect(EVAL_SCHEMA.required).toContain("points");
    const pts = (EVAL_SCHEMA.properties as Record<string, { required: string[] }>).points;
    expect(pts?.required.length).toBe(6);
  });
});

describe("informe a partir de la evaluación", () => {
  it("usa solo lo evaluado: nota, error principal con corrección, puntos fuertes y ejercicio", async () => {
    const { reportFromEval } = await import("./openai-eval");
    const s = toStoredReview(evalOf({}));
    s.gno.errors[1]!.correction = "arma antes";
    s.gno.errors[1]!.exercise = "3 x 10 voleas";
    const txt = reportFromEval(s);
    expect(txt).toContain("6,3/10");
    expect(txt.indexOf("armado tardío")).toBeLessThan(txt.indexOf("no recupera"));
    expect(txt).toContain("En el armado");
    expect(txt).toContain("**Corrección:** arma antes.");
    expect(txt).toContain("buen split step");
    expect(txt).toContain("**Ejercicio clave:** 3 x 10 voleas");
  });
});

import { describe, expect, it } from "vitest";
import { bandOf, EVAL_SCHEMA_V2, parseScoreBands, playerWarnings, qualityControl, reliabilityIndicators, toStoredReviewV2, type ErrorV2, type OpenAiEvalV2, type SectionV2 } from "./openai-eval-v2";

const sec = (points: number | null, deficiencies: string[] = [], positives: string[] = ["bien"]): SectionV2 => ({ points, confidence: 0.8, observed: "o", positives, deficiencies, limitations: "", missing_for_higher: "", evidence: [{ t: 0, observation: "x", basis: "observed" }], justification: "j" });
const err = (p: Partial<ErrorV2>): ErrorV2 => ({ id: "E1", name: "n", kind: "confirmed", basis: "observed", phase: "impact", segment: "racket", observed: "o", frames: ["IMPACTO"], at: 0, cause: "c", consequence: "q", severity: "moderate", confidence: 0.8, primary: "impact_quality", deducted: 3, secondary: [], justification: "j", correction: "corr", exercise: "ex", ...p });
const ev = (errors: ErrorV2[], points: Partial<Record<string, SectionV2>> = {}): OpenAiEvalV2 => ({
  stroke_check: { verdict: "compatible", evidence: [] },
  laterality_seen: "left",
  perspective_seen: "45",
  capture: { quality: "limited", optimal: false, issues: [] },
  ball_visible: true,
  phases: { impact: { status: "improve", note: "n", confidence: 0.6 } },
  segments: { racket: { status: "improve", note: "n", confidence: 0.8 } },
  errors,
  points: {
    preparation_reading: sec(8.5),
    positioning_distance: sec(12, ["E1"]),
    kinetic_chain: sec(19, ["E1"]),
    impact_quality: sec(17.5, ["E1"]),
    racket_path: sec(10.5, ["E1"]),
    finish_recovery: sec(8, ["E1"]),
    ...points,
  } as OpenAiEvalV2["points"],
  strengths: [],
  checks: [],
  not_evaluable: [],
  card: { objective: "o", strengths: ["a"], improvements: [{ text: "m", error_id: "E1" }], coach_tip: "t" },
  summary: "s",
  overall_confidence: 0.76,
});

describe("evaluación v2 trazable", () => {
  it("misma suma del servidor que la v1 (75,5) y no descuenta nada más", () => {
    const s = toStoredReviewV2(ev([err({ secondary: [{ section: "kinetic_chain", deducted: 2, justification: "la pala llega tarde y frena la transferencia del tronco" }] })]));
    expect(s.total.sum).toBe(75.5);
    expect(s.total.score100).toBe(75.5);
    expect(s.schema).toBe("v2");
  });

  it("detecta un mismo error que resta en apartados no declarados (penalización repetida)", () => {
    const qc = qualityControl(ev([err({ secondary: [{ section: "kinetic_chain", deducted: 2, justification: "la pala llega tarde y frena la transferencia del tronco" }] })]));
    const dup = qc.filter((q) => q.code === "duplicate_penalty").map((q) => q.section);
    expect(dup).toEqual(expect.arrayContaining(["positioning_distance", "racket_path", "finish_recovery"]));
    expect(dup).not.toContain("kinetic_chain");
  });

  it("una hipótesis o una limitación de perspectiva no deben restar puntos", () => {
    const qc = qualityControl(ev([err({ kind: "hypothesis" }), err({ id: "E2", kind: "perspective_limit", deducted: 1 })]));
    expect(qc.some((q) => q.code === "unconfirmed_deduction" && q.errorId === "E1")).toBe(true);
    expect(qc.some((q) => q.code === "visibility_deduction" && q.errorId === "E2")).toBe(true);
  });

  it("avisa de puntos no obtenidos sin deficiencia registrada y de notas altas sin evidencias positivas", () => {
    const qc = qualityControl(ev([], { preparation_reading: sec(9, [], []), positioning_distance: sec(12) }));
    expect(qc.find((q) => q.code === "unexplained_gap" && q.section === "positioning_distance")?.points).toBe(3);
    expect(qc.some((q) => q.code === "no_positive_evidence" && q.section === "preparation_reading")).toBe(true);
  });

  it("solo los errores confirmados o posibles pasan a «qué puedes mejorar»", () => {
    const s = toStoredReviewV2(ev([err({}), err({ id: "E2", kind: "hypothesis" }), err({ id: "E3", kind: "possible", severity: "critical" })]));
    expect(s.gno.errors.length).toBe(2);
    expect(s.gno.errors[1]!.influence).toBe("high");
  });

  it("escala cualitativa configurable y de la ejecución (75,5 = competición avanzada)", () => {
    expect(bandOf(75.5)).toBe("Competición avanzada");
    expect(bandOf(null)).toBeNull();
    expect(parseScoreBands([{ min: 50, label: "A" }])).toHaveLength(12);
    expect(bandOf(60, parseScoreBands([{ min: 0, label: "B" }, { min: 50, label: "A" }]))).toBe("A");
  });

  it("indicadores de fiabilidad separados y avisos sencillos", () => {
    const s = toStoredReviewV2(ev([]));
    const r = reliabilityIndicators({ review: s, metrics: [{ kind: "measured" }, { kind: "estimated" }, { kind: "not_evaluable" }, { kind: "estimated" }], engine: { confidence: 0.68, factors: { visibility: 0.72 } } });
    expect(r.coverage).toBe(0.75);
    expect(r.weighted).toBe(1);
    expect(r.engine).toBe(0.68);
    expect(r.visual).toBe(0.76);
    expect(playerWarnings(s)).toEqual(["perspective"]);
  });

  it("esquema estricto", () => {
    expect(EVAL_SCHEMA_V2.additionalProperties).toBe(false);
    expect(EVAL_SCHEMA_V2.required).toContain("card");
  });
});

describe("neutralidad (apartado 7)", () => {
  it("una optimización o una diferencia estética no pueden restar", () => {
    const qc = qualityControl(ev([err({ kind: "optimization" }), err({ id: "E2", severity: "aesthetic", deducted: 1 })]));
    expect(qc.some((q) => q.code === "unconfirmed_deduction" && q.errorId === "E1")).toBe(true);
    expect(qc.some((q) => q.code === "aesthetic_deduction" && q.errorId === "E2")).toBe(true);
  });
  it("una evaluación sin errores es válida y suma sus puntos", () => {
    const s = toStoredReviewV2(ev([], { positioning_distance: sec(15), kinetic_chain: sec(25), impact_quality: sec(25), racket_path: sec(15), finish_recovery: sec(10), preparation_reading: sec(10) }));
    expect(s.total.score100).toBe(100);
    expect(s.gno.errors).toEqual([]);
  });
});

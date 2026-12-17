import { describe, expect, it } from "vitest";
import { POINTS_KEYS } from "./openai-eval";
import { EVAL_SCHEMA_V2_ESSENTIAL, expandEssential, toStoredReviewEssential, type OpenAiEvalEssential } from "./openai-eval-essential";
import { EVAL_SCHEMA_V2, qualityControl } from "./openai-eval-v2";

const sec = (points: number | null, deficiencies: string[] = [], positives: string[] = ["bien"]) => ({ points, confidence: 0.8, positives, deficiencies, missing_for_higher: "", evidence: [{ t: 0, observation: "x", basis: "observed" as const }], justification: "j" });
const ess = (over: Partial<OpenAiEvalEssential> = {}): OpenAiEvalEssential => ({
  stroke_check: { verdict: "compatible", evidence: ["e"] },
  laterality_seen: "left",
  perspective_seen: "45",
  capture: { quality: "limited", optimal: false, issues: ["45°"] },
  ball_visible: true,
  phases: { impact: { status: "improve", note: "n", confidence: 0.6 } },
  segments: { racket: { status: "ok", note: "", confidence: 0.8 } },
  errors: [{ id: "E1", name: "n", kind: "confirmed", basis: "observed", phase: "impact", segment: "racket", observed: "o", frames: ["IMPACTO"], at: 0, severity: "moderate", confidence: 0.8, primary: "impact_quality", deducted: 3, secondary: [], why: "causa y repercusión", correction: "corr" }],
  points: {
    preparation_reading: sec(8.5),
    positioning_distance: sec(12),
    kinetic_chain: sec(19),
    impact_quality: sec(17.5, ["E1"]),
    racket_path: sec(10.5),
    finish_recovery: sec(8),
  },
  checks: [],
  not_evaluable: [],
  limitations: ["pelota fuera de cuadro tras el impacto"],
  card: { objective: "o", strengths: ["buena base"], improvements: [{ text: "m", error_id: "E1" }], coach_tip: "t" },
  summary: "s",
  overall_confidence: 0.76,
  ...over,
});

describe("GNOHUB V2 Essential", () => {
  it("mismos apartados y mismos campos de puntuación que la V2 (solo cambia la extensión)", () => {
    type S = { properties: Record<string, unknown> };
    const full = (EVAL_SCHEMA_V2.properties.points as S).properties;
    const short = (EVAL_SCHEMA_V2_ESSENTIAL.properties.points as S).properties;
    expect(Object.keys(short)).toEqual(Object.keys(full));
    expect(Object.keys(short)).toEqual([...POINTS_KEYS]);
    // trazabilidad de errores intacta: apartado principal, descuento y secundarios justificados
    for (const k of ["id", "kind", "basis", "severity", "primary", "deducted", "secondary", "frames", "confidence"]) expect(((EVAL_SCHEMA_V2_ESSENTIAL.properties.errors as { items: S }).items).properties).toHaveProperty(k);
  });

  it("la suma la hace el servidor igual que en la V2 (75,5) y marca la variante", () => {
    const s = toStoredReviewEssential(ess());
    expect(s.total.sum).toBe(75.5);
    expect(s.schema).toBe("v2");
    expect(s.variant).toBe("essential");
    expect(s.gno.capture.issues).toContain("pelota fuera de cuadro tras el impacto");
  });

  it("el control de penalizaciones duplicadas funciona igual tras expandir", () => {
    const e = ess({ points: { ...ess().points, kinetic_chain: sec(19, ["E1"]) } });
    expect(qualityControl(expandEssential(e)).some((f) => f.code === "duplicate_penalty")).toBe(true);
    expect(qualityControl(expandEssential(ess())).some((f) => f.code === "duplicate_penalty")).toBe(false);
  });

  it("no inventa contenido: lo no escrito queda vacío y las fortalezas son las de la tarjeta", () => {
    const x = expandEssential(ess());
    expect(x.errors[0]!.exercise).toBe("");
    expect(x.errors[0]!.cause).toBe("causa y repercusión");
    expect(x.points.impact_quality.observed).toBe("");
    expect(x.strengths.map((s) => s.note)).toEqual(["buena base"]);
  });
});

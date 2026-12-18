import { describe, expect, it } from "vitest";
import { applyReview, coherenceCheck, evidenceReviews, evidenceRule, invalidCriteria, levelToPoints, qcV3, scoreGlobal, scoreSection, type CriterionV3, type DeficiencyV3, type SectionV3 } from "./eval-v3";
import { POINTS_KEYS, type PointsKey } from "./openai-eval";

const crit = (id: string, level: number | null, o: Partial<CriterionV3> = {}): CriterionV3 => ({
  id,
  key: false,
  dynamic: false,
  level,
  status: level === null ? "not_observable" : "seen",
  clarity: 0.8,
  frames: ["-0,20", "-0,10"],
  sequence: 3,
  phaseCovered: true,
  positives: ["p"],
  missingForNext: level !== null && level < 9 ? "falta x" : "",
  deficiencies: [],
  ...o,
});
const sec = (key: PointsKey, levels: (number | null)[], keyIdx = [0]) => ({ key, criteria: levels.map((l, i) => crit(`c${i}`, l, { key: keyIdx.includes(i) })) });
const all = (level: number): SectionV3[] => POINTS_KEYS.map((k) => sec(k, [level, level, level]));

describe("GNOHUB V3 · puntuación por méritos", () => {
  it("nivel N = N × 10 % del máximo, con un decimal y sin suelo artificial", () => {
    expect(levelToPoints(6, 25)).toBe(15);
    expect(levelToPoints(7.5, 15)).toBe(11.3);
    expect(levelToPoints(0, 10)).toBe(0);
    expect(levelToPoints(2, 25)).toBe(5);
  });

  it("no parte del máximo: un golpe funcional sin errores (todo 6) da 60", () => {
    const g = scoreGlobal(all(6));
    expect(g.score100).toBe(60);
    expect(g.status).toBe("definitive");
  });

  it("separa calidad y confianza: la claridad no cambia los puntos", () => {
    const clear = scoreGlobal(all(8));
    const blurry = scoreGlobal(all(8).map((s) => ({ ...s, criteria: s.criteria.map((c) => ({ ...c, clarity: 0.65 })) })));
    expect(blurry.score100).toBe(clear.score100);
    expect(blurry.confidence).toBeLessThan(clear.confidence);
  });

  it("lo no observable no suma ni resta: queda fuera de la media", () => {
    const s = scoreSection({ key: "kinetic_chain", criteria: [crit("a", 7, { key: true }), crit("b", 7), crit("c", null)] });
    expect(s.level).toBe(7);
    expect(s.notObservable).toEqual(["c"]);
    expect(s.confidence).toBeLessThan(0.8);
  });

  it("criterio clave no visto o cobertura < 0,6 → apartado no evaluable", () => {
    expect(scoreSection({ key: "impact_quality", criteria: [crit("a", null, { key: true }), crit("b", 8), crit("c", 8)] }).evaluable).toBe(false);
    expect(scoreSection({ key: "impact_quality", criteria: [crit("a", 8, { key: true }), crit("b", null), crit("c", null), crit("d", null)] }).evaluable).toBe(false);
  });

  it("caso: impacto oculto → no hay nota global (no se pone una nota por defecto)", () => {
    const s = all(8).map((x) => (x.key === "impact_quality" ? { ...x, criteria: x.criteria.map((c) => ({ ...c, level: null, status: "not_observable" as const, reason: "occlusion" as const })) } : x));
    const g = scoreGlobal(s);
    expect(g.status).toBe("none");
    expect(g.score100).toBeNull();
  });

  it("caso: recuperación cortada → terminación no evaluable, nota provisional con rango", () => {
    const s = all(7).map((x) => (x.key === "finish_recovery" ? { ...x, criteria: [crit("equilibrio", 7, { key: true }), crit("recuperacion", null, { key: true, reason: "out_of_frame" })] } : x));
    const g = scoreGlobal(s);
    expect(g.status).toBe("provisional");
    expect(g.evaluatedWeight).toBe(90);
    expect(g.score100).toBe(70);
    expect(g.range).toEqual({ min: 63, max: 73 });
  });

  it("revisión obligatoria: un 9 sin evidencias positivas ni secuencia no se acepta", () => {
    const s = { key: "kinetic_chain" as const, criteria: [crit("a", 9, { key: true, dynamic: true, sequence: 1, positives: [] })] };
    const r = evidenceReviews(s);
    expect(r).toHaveLength(1);
    expect(r[0]!.missing.join(" ")).toMatch(/secuencia/);
    expect(r[0]!.missing.join(" ")).toMatch(/ausencia de errores no basta/);
  });

  it("el 10 exige la fase completa vista, no más fotogramas ni un vídeo más largo", () => {
    const long = { key: "finish_recovery" as const, criteria: [crit("a", 10, { key: true, frames: Array.from({ length: 20 }, (_, i) => `${i}`), clarity: 0.95, positives: ["a", "b"], phaseCovered: false })] };
    expect(evidenceReviews(long)[0]!.missing).toContain("fase completa vista");
    expect(evidenceRule(10).minFrames).toBe(2);
  });

  it("revisión A ajusta al nivel demostrado (nunca hacia arriba); B deja no observable; sin decisión, no observable", () => {
    const s: SectionV3[] = [{ key: "impact_quality", criteria: [crit("a", 9, { key: true, clarity: 0.5 }), crit("b", 9, { clarity: 0.5 }), crit("c", 8, { clarity: 0.5 })] }];
    const reviews = evidenceReviews(s[0]!);
    const { sections, log } = applyReview(s, reviews, [
      { section: "impact_quality", criterion: "a", kind: "A", level: 9.5, frames: [], note: "intento de subir" },
      { section: "impact_quality", criterion: "b", kind: "B", reason: "between_frames", note: "contacto entre fotogramas" },
    ]);
    const [a, b, c] = sections[0]!.criteria;
    expect(a!.status).toBe("not_observable"); // subir no es válido → no observable
    expect(b!.reason).toBe("between_frames");
    expect(c!.status).toBe("not_observable");
    expect(log).toHaveLength(3);
    const ok = applyReview(s, reviews, [{ section: "impact_quality", criterion: "a", kind: "A", level: 7, frames: ["0,00"], note: "visto: contacto algo retrasado" }]);
    expect(ok.sections[0]!.criteria[0]!.level).toBe(7);
  });

  it("caso: compensación visible → baja solo su criterio propio; en otro, solo con consecuencia propia", () => {
    const d: DeficiencyV3[] = [{ id: "D1", cls: "confirmed", home: { section: "positioning_distance", criterion: "distancia" }, consequences: [] }];
    const s: SectionV3[] = [
      { key: "positioning_distance", criteria: [crit("distancia", 6, { key: true, deficiencies: ["D1"] })] },
      { key: "impact_quality", criteria: [crit("punto", 6, { key: true, deficiencies: ["D1"] })] },
    ];
    expect(qcV3(s, d).map((q) => q.code)).toEqual(["duplicate_penalty"]);
    d[0]!.consequences.push({ section: "impact_quality", criterion: "punto", effect: "contacto retrasado", frames: ["0,00"] });
    expect(qcV3(s, d)).toEqual([]);
  });

  it("no baja niveles con posibles errores o límites de la grabación", () => {
    const d: DeficiencyV3[] = [{ id: "D2", cls: "possible", home: { section: "impact_quality", criterion: "cara" }, consequences: [] }];
    const q = qcV3([{ key: "impact_quality", criteria: [crit("cara", 5, { key: true, deficiencies: ["D2"] })] }], d);
    expect(q.map((x) => x.code)).toContain("unverified_lowering");
  });

  it("coherencia: no cambia la nota; ≥ 1,5 niveles de diferencia pide revisar los apartados afectados", () => {
    const g = scoreGlobal(all(8.5));
    const c = coherenceCheck(6.5, g);
    expect(c.review).toBe(true);
    expect(c.gap).toBe(-2);
    expect(coherenceCheck(7.5, g).review).toBe(false);
    expect(g.score100).toBe(85);
  });

  it("rechaza datos incoherentes (nivel en un criterio no observable, más de un decimal)", () => {
    expect(invalidCriteria({ key: "racket_path", criteria: [crit("a", 7, { status: "not_observable" }), crit("b", 7.25)] })).toHaveLength(2);
  });
});

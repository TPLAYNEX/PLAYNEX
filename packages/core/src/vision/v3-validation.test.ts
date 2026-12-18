/**
 * VALIDACIÓN OFFLINE (solo pruebas): referencias del criterio de ChatGPT del 16-12-2026 con las
 * correcciones de José. NUNCA se envían al modelo ni se usan para fijar notas: solo comprueban que la
 * agregación por pesos del motor es coherente con esas valoraciones por apartado.
 * Correspondencia SIN inventar apartados: preparación → preparation_reading; cadena → kinetic_chain;
 * impacto → impact_quality; recuperación / terminación → finish_recovery. «Rangos» NO se equipara a
 * positioning_distance (distancia) ni a ningún otro apartado: queda fuera de la comparación.
 */
import { describe, expect, it } from "vitest";
import { scoreGlobal, type CriterionV3, type SectionV3 } from "./eval-v3";
import { RUBRIC_VOLEA_CORTADA, rubricText } from "./rubric-volea";

type Ref = { label: string; global: number; sections: Partial<Record<"preparation_reading" | "kinetic_chain" | "impact_quality" | "finish_recovery", number>>; unmapped: Record<string, number> };
const REFS: Ref[] = [
  { label: "alta", global: 89, sections: { preparation_reading: 94, kinetic_chain: 90, impact_quality: 87, finish_recovery: 90 }, unmapped: { rangos: 88 } },
  { label: "media corregida", global: 65, sections: { preparation_reading: 75, kinetic_chain: 60, impact_quality: 65, finish_recovery: 60 }, unmapped: { rangos: 70 } },
  { label: "básica corregida", global: 53, sections: { kinetic_chain: 52, impact_quality: 58, finish_recovery: 42 }, unmapped: {} },
];

/** Apartados con todos sus criterios vistos al nivel indicado; los no referenciados, no observables. */
function sectionsAt(ref: Ref): SectionV3[] {
  return RUBRIC_VOLEA_CORTADA.sections.map((s) => {
    const v = ref.sections[s.key as keyof Ref["sections"]];
    return {
      key: s.key,
      criteria: s.criteria.map((c): CriterionV3 => ({ id: c.id, key: c.key, dynamic: c.dynamic, level: v === undefined ? null : v / 10, status: v === undefined ? "not_observable" : "seen", clarity: 0.9, frames: ["#1", "#2"], sequence: 3, phaseCovered: true, positives: [], missingForNext: "", deficiencies: [], reason: v === undefined ? "other" : null })),
    };
  });
}

describe("validación offline frente a referencias (no se envían al modelo)", () => {
  it("«rangos» no se equipara a distancia ni a ningún apartado, y no se inventan apartados", () => {
    expect(RUBRIC_VOLEA_CORTADA.sections.map((s) => s.key).sort()).toEqual(["finish_recovery", "impact_quality", "kinetic_chain", "positioning_distance", "preparation_reading", "racket_path"]);
    for (const r of REFS) expect(Object.keys(r.sections)).not.toContain("positioning_distance");
  });
  for (const ref of REFS) {
    it(`con los apartados de la referencia ${ref.label}, la agregación por los seis pesos da su nota global (±2)`, () => {
      const score = scoreGlobal(sectionsAt(ref), 1);
      const ev = score.sections.filter((s) => s.evaluable);
      const normalized = (ev.reduce((a, s) => a + (s.points ?? 0), 0) / ev.reduce((a, s) => a + s.max, 0)) * 100;
      expect(Math.abs(normalized - ref.global)).toBeLessThanOrEqual(2);
      for (const s of ev) expect(s.level! * 10).toBeCloseTo(ref.sections[s.key as keyof Ref["sections"]]!, 6);
    });
  }
  it("las referencias no aparecen en lo que recibe el modelo", () => {
    const t = rubricText(RUBRIC_VOLEA_CORTADA, "forehand") + rubricText(RUBRIC_VOLEA_CORTADA, "backhand");
    for (const r of REFS) {
      // «alta» es palabra corriente de la escala («pala alta»); se busca como etiqueta de referencia
      expect(t).not.toMatch(new RegExp(`(referencia|nota|caso|nivel)\\s+${r.label}|${r.label.includes(" ") ? r.label : "\\b$^"}`, "i"));
      for (const n of [r.global, ...Object.values(r.sections)]) expect(t).not.toMatch(new RegExp(`\\b${n}\\b`));
    }
  });
});

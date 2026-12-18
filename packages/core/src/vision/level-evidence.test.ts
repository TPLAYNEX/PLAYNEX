import { describe, expect, it } from "vitest";
import { scoreGlobal, type CriterionV3, type SectionV3 } from "./eval-v3";
import { applyLevelEvidence, isGenericEvidence } from "./level-evidence";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import { RUBRIC_VOLEA_CORTADA, rubricText } from "./rubric-volea";
import { forbiddenReference } from "./v3-openai";
import { recalcFromEvidence } from "./v3-history";
import { memoryStore, runV3, simulatedEvaluator, type V3Input } from "./v3-pipeline";

const R = RUBRIC_VOLEA_CORTADA;
const crit = (o: Partial<CriterionV3> & { id: string }): CriterionV3 => ({ key: true, dynamic: true, level: 7, status: "seen", clarity: 0.85, frames: ["#9", "#10"], sequence: 3, phaseCovered: true, positives: ["rasgo visto"], levelEvidence: [], missingForNext: "x", deficiencies: [], reason: null, ...o });
const sec = (key: SectionV3["key"], criteria: CriterionV3[]): SectionV3 => ({ key, criteria });
const ev = (level: number, text: string, frames = ["#9", "#10"]) => ({ level, text, frames });
const levelOf = (out: { sections: SectionV3[] }, key: string, id: string) => out.sections.find((s) => s.key === key)!.criteria.find((c) => c.id === id)!.level;

describe("regla de evidencia específica para niveles 8, 9 y 10", () => {
  it("caso medio: niveles ≤ 7 no se tocan (la regla nunca sube ni resta a lo medio)", () => {
    const out = applyLevelEvidence([sec("impact_quality", [crit({ id: "punto", level: 6.5 }), crit({ id: "cara", level: 7 })])], R);
    expect(levelOf(out, "impact_quality", "punto")).toBe(6.5);
    expect(out.trace).toEqual([]);
  });
  it("caso excelente: 9 con el rasgo de nivel 9 de la escala y sus imágenes se mantiene; 10 necesita además el de 10", () => {
    const out = applyLevelEvidence(
      [
        sec("kinetic_chain", [
          crit({ id: "peso", level: 9.2, levelEvidence: [ev(9, "cadena integrada: el cuerpo avanza en el contacto")] }),
          crit({ id: "secuencia", level: 10, levelEvidence: [ev(9, "codo y muñeca sin aceleración aislada"), ev(10, "secuencia completa con tronco estable")] }),
        ]),
      ],
      R,
    );
    expect(levelOf(out, "kinetic_chain", "peso")).toBe(9.2);
    expect(levelOf(out, "kinetic_chain", "secuencia")).toBe(10);
  });
  it("caso insuficiente: ausencia de errores o frase genérica no demuestra 8-10 → nivel inferior realmente demostrado", () => {
    const out = applyLevelEvidence(
      [
        sec("impact_quality", [
          crit({ id: "punto", level: 9, levelEvidence: [ev(9, "buena ejecución, sin errores")] }),
          crit({ id: "cara", level: 9, levelEvidence: [ev(9, "golpe limpio"), ev(8, "contacto delante y cara estable en los fotogramas más cercanos")] }),
          crit({ id: "muneca", level: 10, levelEvidence: [ev(9, "cara y muñeca sin cambio entre fotogramas contiguos")] }),
        ]),
      ],
      R,
    );
    expect(levelOf(out, "impact_quality", "punto")).toBe(7);
    expect(levelOf(out, "impact_quality", "cara")).toBe(8);
    expect(levelOf(out, "impact_quality", "muneca")).toBe(9);
    expect(out.trace.find((t) => t.criterion === "punto")!.reasons.join(" ")).toContain("genérica");
    expect(isGenericEvidence("No se aprecian fallos")).toBe(true);
    expect(isGenericEvidence("Correcto")).toBe(true);
  });
  it("evidencia repetida en otro criterio o sin imágenes no cuenta; lo no observable sigue sin nota (no se penaliza)", () => {
    const same = "contacto delante y cara estable en los fotogramas más cercanos";
    const out = applyLevelEvidence(
      [
        sec("impact_quality", [
          crit({ id: "punto", level: 8, levelEvidence: [ev(8, same)] }),
          crit({ id: "cara", level: 8, levelEvidence: [ev(8, same)] }),
          crit({ id: "muneca", level: 8, levelEvidence: [ev(8, "contacto delante del cuerpo", [])] }),
          crit({ id: "cabeza", level: null, status: "not_observable", reason: "occlusion" }),
        ]),
      ],
      R,
    );
    expect(levelOf(out, "impact_quality", "punto")).toBe(8);
    expect(levelOf(out, "impact_quality", "cara")).toBe(7);
    expect(levelOf(out, "impact_quality", "muneca")).toBe(7);
    expect(levelOf(out, "impact_quality", "cabeza")).toBe(null);
  });
  it("sin doble descuento: una deficiencia ya bajó su criterio y la regla no vuelve a restar; nunca sube un nivel", () => {
    const out = applyLevelEvidence([sec("racket_path", [crit({ id: "recorrido", level: 8, deficiencies: ["d1"], levelEvidence: [ev(8, "recorrido correcto con amplitud algo variable")] }), crit({ id: "direccion", level: 6, levelEvidence: [ev(9, "descenso con avance y penetración")] })])], R);
    expect(levelOf(out, "racket_path", "recorrido")).toBe(8);
    expect(levelOf(out, "racket_path", "direccion")).toBe(6);
  });
});

describe("reglas biomecánicas funcionales (ejemplos contrastados, sin objetivos)", () => {
  it("la escala que recibe el modelo incluye las distinciones funcionales y ningún objetivo ni referencia", () => {
    const t = rubricText(R, "forehand");
    for (const s of ["armado amplio y anticipado", "apoyo delantero", "cadena integrada", "Brazo libre", "corte excesivamente vertical sin penetración", "zancada que frena", "bote, efecto ni resultado", "No premies por defecto"]) expect(t).toContain(s);
    expect(forbiddenReference([t, rubricText(R, "backhand")])).toBe(null);
    expect(t).not.toMatch(/chatgpt|referencia|\b(89|65|53)\b/i);
  });
  it("armado amplio funcional: un 9 de preparación con su rasgo se mantiene (no penaliza la amplitud)", () => {
    const out = applyLevelEvidence([sec("preparation_reading", [crit({ id: "pala", level: 9, levelEvidence: [ev(9, "lista con margen y orientación adecuada; armado amplio pero a tiempo")] })])], R);
    expect(levelOf(out, "preparation_reading", "pala")).toBe(9);
  });
  it("apoyo delantero tras el impacto con avance corporal: el 8 de cadena se mantiene", () => {
    const out = applyLevelEvidence([sec("kinetic_chain", [crit({ id: "peso", level: 8, levelEvidence: [ev(8, "tronco y brazo coordinados con avance corporal; apoyo delantero tras el impacto")] })])], R);
    expect(levelOf(out, "kinetic_chain", "peso")).toBe(8);
  });
  it("corte vertical sin penetración NO demuestra el 9 del recorrido; descenso con avance sí", () => {
    const vertical = applyLevelEvidence([sec("racket_path", [crit({ id: "recorrido", level: 9, levelEvidence: [ev(9, "corte muy vertical de la pala")] })])], R);
    const avance = applyLevelEvidence([sec("racket_path", [crit({ id: "recorrido", level: 9, levelEvidence: [ev(9, "descenso con avance y penetración hacia la red")] })])], R);
    expect(levelOf(vertical, "racket_path", "recorrido")).toBe(7);
    expect(levelOf(avance, "racket_path", "recorrido")).toBe(9);
  });
  it("zancada que frena NO demuestra el 9 de recuperación; equilibrio con pala alta sí", () => {
    const frena = applyLevelEvidence([sec("finish_recovery", [crit({ id: "recuperacion", level: 9, levelEvidence: [ev(9, "zancada larga que frena la recolocación")] })])], R);
    const ok = applyLevelEvidence([sec("finish_recovery", [crit({ id: "recuperacion", level: 9, levelEvidence: [ev(9, "equilibrio y pala alta enseguida tras el golpe")] })])], R);
    expect(levelOf(frena, "finish_recovery", "recuperacion")).toBe(7);
    expect(levelOf(ok, "finish_recovery", "recuperacion")).toBe(9);
  });
});

describe("equivalencia lateral: misma evidencia, mismo resultado (derecha o revés, diestro o zurdo)", () => {
  function body(): Landmark[] {
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
    const pts: [number, number, number][] = [[LM.nose, 0.5, 0.25], [LM.lShoulder, 0.44, 0.33], [LM.rShoulder, 0.56, 0.33], [LM.lElbow, 0.4, 0.42], [LM.rElbow, 0.62, 0.42], [LM.lWrist, 0.38, 0.5], [LM.rWrist, 0.66, 0.36], [LM.lHip, 0.46, 0.55], [LM.rHip, 0.54, 0.55], [LM.lKnee, 0.45, 0.7], [LM.rKnee, 0.55, 0.7], [LM.lAnkle, 0.45, 0.85], [LM.rAnkle, 0.56, 0.85]];
    for (const [i, x, y] of pts) lm[i] = { x, y, v: 0.95 };
    return lm;
  }
  const pose: PoseFrame[] = Array.from({ length: 46 }, (_, i) => ({ t: i / 30, lm: body() }));
  const input = (stroke: string, hand: "right" | "left"): V3Input => ({ analysisId: "x", stroke, hand, perspectiveDeg: 45, videoW: 2160, videoH: 3840, duration: 1.52, impactT: 1.03, pose, overviewSheets: [{ w: 1120, h: 1494 }], model: "gpt-6.2-sol" });
  // Evidencia de nivel 9 tomada de la propia escala de cada apartado (texto distinto por criterio)
  const evidenceFor = (section: string, criterion: string) => [{ level: 9, text: `${R.sections.find((s) => s.key === section)!.levels.find(([n]) => n === "9")![1]} (${criterion})`, frames: ["#9", "#10"] }];
  it("misma evidencia → misma nota en los cuatro casos", async () => {
    const scores: (number | null)[] = [];
    for (const [stroke, hand] of [["volea_cortada_derecha", "right"], ["volea_cortada_derecha", "left"], ["volea_cortada_reves", "right"], ["volea_cortada_reves", "left"]] as const) {
      const r = await runV3(input(stroke, hand), simulatedEvaluator({ level: 9, clarity: 0.9, levelEvidence: evidenceFor }), { store: memoryStore(), spendAllowed: false });
      scores.push(r.status === "completed" ? r.score!.score100 : null);
    }
    expect(new Set(scores).size).toBe(1);
    expect(scores[0]).not.toBe(null);
  });
});

describe("comparativa recalculada desde evidencia guardada (sin sobrescribir ni inventar)", () => {
  it("sin evidencia guardada → no recalculable, con el motivo", () => {
    expect(recalcFromEvidence({ score: { score100: 80 } })).toEqual({ available: false, reason: "esta prueba no guardó la evidencia por criterio; no se puede recalcular sin inventar" });
  });
  it("con evidencia guardada → nota original y recalculada por apartado, con motivos; el original no se modifica", () => {
    const sections = [sec("impact_quality", [crit({ id: "punto", level: 9, levelEvidence: [ev(9, "sin errores")] }), crit({ id: "cara", level: 7 }), crit({ id: "muneca", level: 7, key: false }), crit({ id: "cabeza", level: 7, key: false })])];
    const original = scoreGlobal(sections, 0.8);
    const result = { score: original, images: { quality: 0.8 }, evidence: { rubric: R.version, sections } };
    const frozen = JSON.stringify(result);
    const rc = recalcFromEvidence(result);
    expect(rc.available).toBe(true);
    if (!rc.available) return;
    const imp = rc.sections.find((s) => s.key === "impact_quality")!;
    expect(imp.recalculated.level!).toBeLessThan(imp.original.level!);
    expect(imp.reasons.join(" ")).toContain("punto: 9 → 7");
    expect(JSON.stringify(result)).toBe(frozen);
  });
});

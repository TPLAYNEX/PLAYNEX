/**
 * GNOHUB V3 · puntuación por méritos técnicos (BORRADOR EN LABORATORIO, pendiente de aprobación).
 *
 * Reglas acordadas con el propietario (18-12-2026):
 *  - Cada criterio recibe un NIVEL de 0 a 10 (un decimal) por la calidad VISTA. No se parte del máximo.
 *  - CALIDAD y CONFIANZA van separadas: la confianza mide cuánto se ha podido ver; nunca cambia
 *    los puntos. Lo no visible no suma ni resta: el criterio queda «no observable».
 *  - Puntos del apartado = (nivel / 10) × máximo del apartado (pesos actuales, sin cambios).
 *  - Nota global = suma de los apartados evaluables con los pesos normalizados; definitiva solo con
 *    los seis; provisional (con rango) si hay ≥ 70 puntos de peso evaluables incluidos impacto y
 *    cadena cinética; si no, no hay nota global.
 *  - Evidencias exigidas, progresivas en todos los niveles; si faltan → REVISIÓN OBLIGATORIA:
 *    A) se ve pero no demuestra el nivel → se ajusta al nivel demostrado (nunca hacia arriba);
 *    B) no se puede comprobar → no observable (baja la confianza, no es una deficiencia).
 *  - La ausencia de errores nunca basta para un 9 o un 10 (exigen evidencias positivas).
 *  - El 10 exige la FASE COMPLETA vista, no más fotogramas ni un vídeo más largo.
 *  - La coherencia biomecánica y funcional (0-10) no suma ni resta: si se separa ≥ 1,5 niveles de
 *    la media ponderada de los apartados evaluables, pide revisarlos con evidencias.
 *  - Una deficiencia baja solo su criterio propio; otro criterio solo puede citarla con una
 *    consecuencia propia visible (fotogramas).
 * Todo es puro y sin coste: el modelo describe y califica; el servidor comprueba y calcula.
 */
import { POINTS_KEYS, POINTS_MAX, type PointsKey } from "./openai-eval";

export type Observation = "seen" | "partial" | "not_observable";
/** Por qué no se ve (no es una deficiencia técnica). */
export type UnobservableReason = "resolution" | "perspective" | "occlusion" | "out_of_frame" | "between_frames" | "other";
export type DeficiencyClass = "confirmed" | "possible" | "adaptation" | "recording_limit" | "not_measurable";

export type CriterionV3 = {
  id: string;
  /** Criterio clave (pesa el doble; si no se ve, el apartado no es evaluable). */
  key: boolean;
  /** Movimiento dinámico: su evidencia es una secuencia de fotogramas, no uno suelto. */
  dynamic: boolean;
  /** Nivel 0-10 con un decimal; null si no observable. */
  level: number | null;
  status: Observation;
  /** Claridad con que se ve (0-1): mide confianza, no calidad. */
  clarity: number;
  /** Fotogramas (etiquetas) que lo muestran. */
  frames: string[];
  /** Fotogramas SEGUIDOS que muestran el movimiento (dinámicos). */
  sequence: number;
  /** ¿Se ve la fase completa del criterio? (exigido para el 10; no depende de la duración del vídeo). */
  phaseCovered: boolean;
  positives: string[];
  /** Qué falta para el nivel siguiente (exigido de 5 a 8). */
  missingForNext: string;
  /** Evidencias específicas por nivel (8, 9, 10) con sus imágenes: ver level-evidence.ts. */
  levelEvidence?: { level: number; text: string; frames: string[] }[];
  /** Deficiencias (ids) que explican el nivel de este criterio. */
  deficiencies: string[];
  reason?: UnobservableReason | null;
};

export type SectionV3 = { key: PointsKey; criteria: CriterionV3[] };

export type DeficiencyV3 = {
  id: string;
  cls: DeficiencyClass;
  /** Criterio donde nace la causa: el único que puede bajar por ella. */
  home: { section: PointsKey; criterion: string };
  /** Otros criterios que la citan con una CONSECUENCIA PROPIA visible. */
  consequences: { section: PointsKey; criterion: string; effect: string; frames: string[] }[];
};

export type EvidenceRule = { minFrames: number; minClarity: number; minSequence: number; needsMissingForNext: boolean; minPositives: number; needsPhase: boolean; needsAllKeySeen: boolean };

/** Requisitos de evidencia por nivel (progresivos; se aplican a TODOS los niveles). */
export function evidenceRule(level: number): EvidenceRule {
  if (level >= 10) return { minFrames: 2, minClarity: 0.85, minSequence: 3, needsMissingForNext: false, minPositives: 2, needsPhase: true, needsAllKeySeen: true };
  if (level >= 9) return { minFrames: 2, minClarity: 0.8, minSequence: 3, needsMissingForNext: false, minPositives: 1, needsPhase: false, needsAllKeySeen: false };
  if (level >= 8) return { minFrames: 2, minClarity: 0.7, minSequence: 2, needsMissingForNext: true, minPositives: 1, needsPhase: false, needsAllKeySeen: false };
  if (level >= 5) return { minFrames: 1, minClarity: 0.6, minSequence: 2, needsMissingForNext: true, minPositives: 0, needsPhase: false, needsAllKeySeen: false };
  return { minFrames: 1, minClarity: 0.6, minSequence: 2, needsMissingForNext: false, minPositives: 0, needsPhase: false, needsAllKeySeen: false };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp01 = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
const observed = (c: CriterionV3) => c.status !== "not_observable" && c.level !== null;
const weight = (c: CriterionV3) => (c.key ? 2 : 1);

export const levelToPoints = (level: number, max: number) => round1((Math.min(10, Math.max(0, level)) / 10) * max);

/** Datos incoherentes que el servidor no acepta (antes de calcular nada). */
export function invalidCriteria(s: SectionV3): string[] {
  const out: string[] = [];
  for (const c of s.criteria) {
    if (c.status === "not_observable" && c.level !== null) out.push(`${s.key}.${c.id}: no observable con nivel`);
    if (c.status !== "not_observable" && c.level === null) out.push(`${s.key}.${c.id}: visto sin nivel`);
    if (c.level !== null && (c.level < 0 || c.level > 10 || round1(c.level) !== c.level)) out.push(`${s.key}.${c.id}: nivel fuera de 0-10 o con más de un decimal`);
  }
  return out;
}

export type ReviewRequest = { section: PointsKey; criterion: string; level: number; missing: string[] };

/** Criterios cuyo nivel no cumple sus evidencias: revisión OBLIGATORIA (no solo un aviso). */
export function evidenceReviews(s: SectionV3): ReviewRequest[] {
  const out: ReviewRequest[] = [];
  const allKeySeen = s.criteria.filter((c) => c.key).every((c) => c.status === "seen");
  for (const c of s.criteria) {
    if (!observed(c)) continue;
    const r = evidenceRule(c.level!);
    const missing: string[] = [];
    if (c.frames.length < r.minFrames) missing.push(`fotogramas ≥ ${r.minFrames}`);
    if (c.clarity < r.minClarity) missing.push(`claridad ≥ ${r.minClarity}`);
    if (c.dynamic && c.sequence < r.minSequence) missing.push(`secuencia ≥ ${r.minSequence}`);
    if (r.needsMissingForNext && !c.missingForNext.trim()) missing.push("qué falta para el nivel siguiente");
    if (c.positives.length < r.minPositives) missing.push(`evidencias positivas ≥ ${r.minPositives} (la ausencia de errores no basta)`);
    if (r.needsPhase && !c.phaseCovered) missing.push("fase completa vista");
    if (r.needsAllKeySeen && !allKeySeen) missing.push("todos los criterios clave del apartado vistos");
    if (missing.length) out.push({ section: s.key, criterion: c.id, level: c.level!, missing });
  }
  return out;
}

export type ReviewDecision = { section: PointsKey; criterion: string } & ({ kind: "A"; level: number; frames: string[]; note: string } | { kind: "B"; reason: UnobservableReason; note: string });
export type ReviewLog = { section: PointsKey; criterion: string; before: number; after: number | null; kind: "A" | "B"; note: string };

/**
 * Aplica la revisión: A ajusta al nivel demostrado (nunca por encima del anterior); B lo deja
 * no observable. Si un criterio pedido no tiene decisión válida, queda NO OBSERVABLE (no se
 * mantiene un nivel sin evidencias).
 */
export function applyReview(sections: SectionV3[], reviews: ReviewRequest[], decisions: ReviewDecision[]): { sections: SectionV3[]; log: ReviewLog[] } {
  const log: ReviewLog[] = [];
  const next = sections.map((s) => ({
    ...s,
    criteria: s.criteria.map((c) => {
      const req = reviews.find((r) => r.section === s.key && r.criterion === c.id);
      if (!req) return c;
      const d = decisions.find((x) => x.section === s.key && x.criterion === c.id);
      if (d?.kind === "A" && Number.isFinite(d.level) && d.level <= req.level && d.level >= 0) {
        const lvl = round1(d.level);
        log.push({ section: s.key, criterion: c.id, before: req.level, after: lvl, kind: "A", note: d.note });
        return { ...c, level: lvl, frames: d.frames.length ? d.frames : c.frames };
      }
      const reason = d?.kind === "B" ? d.reason : "other";
      log.push({ section: s.key, criterion: c.id, before: req.level, after: null, kind: "B", note: d?.note ?? "sin decisión válida: queda no observable" });
      return { ...c, level: null, status: "not_observable" as const, reason };
    }),
  }));
  return { sections: next, log };
}

export type SectionScore = {
  key: PointsKey;
  max: number;
  evaluable: boolean;
  /** Nivel demostrado (calidad), 0-10 con un decimal. */
  level: number | null;
  points: number | null;
  /** Parte del peso de criterios que se ha podido ver (0-1). */
  coverage: number;
  /** Confianza del apartado (0-1): cobertura × claridad. No cambia los puntos. */
  confidence: number;
  notObservable: string[];
  why: string | null;
};

export function scoreSection(s: SectionV3): SectionScore {
  const max = POINTS_MAX[s.key];
  const total = s.criteria.reduce((a, c) => a + weight(c), 0);
  const obs = s.criteria.filter(observed);
  const wObs = obs.reduce((a, c) => a + weight(c), 0);
  const coverage = total ? wObs / total : 0;
  const keyMissing = s.criteria.filter((c) => c.key && !observed(c)).map((c) => c.id);
  const clarity = wObs ? obs.reduce((a, c) => a + weight(c) * clamp01(c.clarity) * (c.status === "partial" ? 0.75 : 1), 0) / wObs : 0;
  const confidence = round1(coverage * clarity * 100) / 100;
  const notObservable = s.criteria.filter((c) => !observed(c)).map((c) => c.id);
  if (!obs.length || coverage < 0.6 || keyMissing.length) {
    return { key: s.key, max, evaluable: false, level: null, points: null, coverage: round1(coverage * 100) / 100, confidence, notObservable, why: keyMissing.length ? `criterio clave no visto: ${keyMissing.join(", ")}` : "cobertura menor que 0,6" };
  }
  const level = round1(obs.reduce((a, c) => a + weight(c) * c.level!, 0) / wObs);
  return { key: s.key, max, evaluable: true, level, points: levelToPoints(level, max), coverage: round1(coverage * 100) / 100, confidence, notObservable, why: null };
}

export type GlobalScore = {
  status: "definitive" | "provisional" | "none";
  /** Nota sobre 100 con los pesos de los apartados evaluables normalizados. */
  score100: number | null;
  /** Rango posible completando lo no evaluable con nivel 0 y 10 (solo provisional). */
  range: { min: number; max: number } | null;
  evaluatedWeight: number;
  /** Confianza global (0-1) = calidad de imagen × confianza ponderada × peso evaluado / 100. */
  confidence: number;
  band: "high" | "medium" | "low";
  sections: SectionScore[];
  why: string | null;
};

/** Nota global. `imageQuality` (Q, 0,6-1) la calcula el servidor con datos objetivos de la imagen. */
export function scoreGlobal(sections: SectionV3[], imageQuality = 1): GlobalScore {
  const scored = POINTS_KEYS.map((k) => scoreSection(sections.find((s) => s.key === k) ?? { key: k, criteria: [] }));
  const ev = scored.filter((s) => s.evaluable);
  const evaluatedWeight = ev.reduce((a, s) => a + s.max, 0);
  // Suma sin redondear por apartado (redondear antes de sumar sesga la nota); se redondea al final
  const pts = ev.reduce((a, s) => a + (s.level! / 10) * s.max, 0);
  const q = Math.min(1, Math.max(0.6, imageQuality));
  const confW = ev.reduce((a, s) => a + s.max * s.confidence, 0);
  const confidence = evaluatedWeight ? Math.round(q * (confW / evaluatedWeight) * (evaluatedWeight / 100) * 100) / 100 : 0;
  const band = confidence >= 0.75 ? "high" : confidence >= 0.55 ? "medium" : "low";
  const core = (["impact_quality", "kinetic_chain"] as PointsKey[]).every((k) => ev.some((s) => s.key === k));
  if (!core || evaluatedWeight < 70) {
    return { status: "none", score100: null, range: null, evaluatedWeight, confidence, band, sections: scored, why: core ? "menos de 70 puntos de peso evaluables" : "impacto o cadena cinética no evaluables" };
  }
  const score100 = round1((100 * pts) / evaluatedWeight);
  const missing = 100 - evaluatedWeight;
  if (missing > 0 || band === "low") {
    return { status: "provisional", score100, range: { min: round1(pts), max: round1(pts + missing) }, evaluatedWeight, confidence, band, sections: scored, why: missing > 0 ? "faltan apartados por evaluar" : "confianza baja" };
  }
  return { status: "definitive", score100, range: null, evaluatedWeight, confidence, band, sections: scored, why: null };
}

/** Coherencia frente a la media ponderada de los apartados evaluables: revisión si se separan ≥ 1,5. */
export function coherenceCheck(coherenceLevel: number | null, g: GlobalScore, threshold = 1.5): { review: boolean; mean: number | null; gap: number | null; sections: PointsKey[] } {
  const ev = g.sections.filter((s) => s.evaluable);
  if (coherenceLevel === null || !ev.length) return { review: false, mean: null, gap: null, sections: [] };
  const mean = round1(ev.reduce((a, s) => a + s.max * s.level!, 0) / ev.reduce((a, s) => a + s.max, 0));
  const gap = round1(coherenceLevel - mean);
  if (Math.abs(gap) < threshold) return { review: false, mean, gap, sections: [] };
  // Afectados: los que se separan de la coherencia en el mismo sentido que la media
  const sections = ev.filter((s) => (gap < 0 ? s.level! - coherenceLevel >= threshold : coherenceLevel - s.level! >= threshold)).map((s) => s.key);
  return { review: true, mean, gap, sections: sections.length ? sections : ev.map((s) => s.key) };
}

export type QcV3 = { code: "duplicate_penalty" | "unverified_lowering" | "unexplained_low" | "unknown_deficiency"; section: PointsKey; criterion: string; detail: string };

/** Penalizaciones duplicadas y bajadas sin justificación propia (se revisan, no se corrigen solas). */
export function qcV3(sections: SectionV3[], deficiencies: DeficiencyV3[]): QcV3[] {
  const out: QcV3[] = [];
  const byId = new Map(deficiencies.map((d) => [d.id, d]));
  for (const s of sections)
    for (const c of s.criteria) {
      if (!observed(c)) continue;
      for (const id of c.deficiencies) {
        const d = byId.get(id);
        if (!d) {
          out.push({ code: "unknown_deficiency", section: s.key, criterion: c.id, detail: id });
          continue;
        }
        const home = d.home.section === s.key && d.home.criterion === c.id;
        const conseq = d.consequences.find((x) => x.section === s.key && x.criterion === c.id && x.effect.trim() && x.frames.length);
        if (!home && !conseq) out.push({ code: "duplicate_penalty", section: s.key, criterion: c.id, detail: `${id} nace en ${d.home.section}.${d.home.criterion}` });
      }
      const lowering = c.deficiencies.map((id) => byId.get(id)).filter((d): d is DeficiencyV3 => Boolean(d));
      if (c.level! < 7 && lowering.length && lowering.every((d) => d.cls !== "confirmed"))
        out.push({ code: "unverified_lowering", section: s.key, criterion: c.id, detail: "solo posibles errores, adaptaciones o límites de la grabación" });
      if (c.level! < 7 && !c.deficiencies.length && !c.missingForNext.trim()) out.push({ code: "unexplained_low", section: s.key, criterion: c.id, detail: "nivel bajo sin deficiencia ni explicación" });
    }
  return out;
}

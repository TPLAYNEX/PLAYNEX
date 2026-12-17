import "server-only";

import { bandOf, parseScoreBands, playerWarnings, POINTS_KEYS, POINTS_MAX, sortGnoErrors, type GnoReview, type PointsKey } from "@playnex/core";
import type { ResultData } from "@/components/vision/analysis-result";

/** Nombre corto de cada apartado en la pantalla del jugador. */
export const SHORT_NAMES: Record<PointsKey, string> = {
  preparation_reading: "Preparación",
  positioning_distance: "Posicionamiento",
  kinetic_chain: "Cadena cinética",
  impact_quality: "Impacto",
  racket_path: "Trayectoria",
  finish_recovery: "Terminación",
};

const fmtT = (t: number) => (Math.abs(t) < 0.005 ? "IMPACTO" : `${t < 0 ? "-" : "+"}${Math.abs(t).toFixed(2).replace(".", ",")} s`);
/** Primera frase completa (sin cortar a mitad). */
const firstSentence = (s: string | null | undefined) => {
  const t = (s ?? "").trim();
  if (!t) return null;
  const m = /^(.+?[.!?])(\s|$)/.exec(t);
  return (m ? m[1]! : t).trim();
};

type Raw = {
  source?: string;
  schema?: string;
  points?: Record<string, { points: number | null; evidence?: { t: number | null }[] }>;
  total?: { score100: number | null; maxEvaluated: number; partial: boolean; byKey: Record<string, number | null> };
  overall_confidence?: number;
  matches_stroke?: boolean | null;
  card?: { objective: string; strengths: string[]; improvements: { text: string; error_id: string | null }[]; coach_tip: string };
  v2?: { errors: { id: string; name: string; correction: string; kind: string }[] };
};

/** Datos de la pantalla de resultados a partir de la evaluación guardada de OpenAI (v1 o v2). */
export function buildResult(input: {
  analysisId: string;
  strokeName: string;
  reviewContent: string;
  gno: GnoReview | null;
  overall: number | null;
  guideObjective: string | null;
  bandsSetting: unknown;
  videoUrl: string | null;
  photoUrl: string | null;
  contactT: number | null;
}): ResultData | null {
  let r: Raw;
  try {
    r = JSON.parse(input.reviewContent) as Raw;
  } catch {
    return null;
  }
  if (r.source !== "openai" || !r.points || !r.total) return null;
  const bands = parseScoreBands(input.bandsSetting);
  const sections = POINTS_KEYS.map((k) => {
    const v = r.total!.byKey[k];
    return { key: k, name: SHORT_NAMES[k], max: POINTS_MAX[k], score10: v === null || v === undefined ? null : Math.round((v / POINTS_MAX[k]) * 100) / 10 };
  });
  // Fortalezas, mejoras y consejo: los del resumen de la v2; en la v1, los de la evaluación
  const errs = input.gno ? sortGnoErrors(input.gno.errors) : [];
  const strengths = (r.card?.strengths?.length ? r.card.strengths : (input.gno?.strengths ?? []).map((s) => s.note)).filter(Boolean).slice(0, 3);
  const improvements = (r.card?.improvements?.length ? r.card.improvements.map((i) => i.text) : errs.map((e) => e.correction || e.observed)).filter(Boolean).slice(0, 3);
  const coachTip = r.card?.coach_tip?.trim() || errs.find((e) => e.correction)?.correction || null;
  // Instantes que existen en la evaluación (para enlazar al vídeo sin inventarlos)
  const times = new Set<string>(["IMPACTO"]);
  for (const k of Object.keys(r.points)) for (const e of r.points[k]?.evidence ?? []) if (typeof e.t === "number") times.add(fmtT(e.t));
  for (const e of input.gno?.errors ?? []) if (typeof e.at === "number") times.add(fmtT(e.at));
  // Preguntas sugeridas según las puntuaciones y los errores
  const ranked = sections.filter((s) => s.score10 !== null).sort((a, b) => a.score10! - b.score10!);
  const low = ranked[0];
  const suggestions = [
    "¿Por qué tengo esta puntuación?",
    low ? `¿Cómo puedo mejorar ${low.name === "Impacto" ? "mi impacto" : `mi ${low.name.toLowerCase()}`}?` : "¿Qué me falta para llegar a un 9?",
    errs.some((e) => e.at !== null) ? "¿En qué momento del vídeo cometo el error?" : "¿Qué diferencia hay con una ejecución profesional?",
    "¿Qué me falta para llegar a un 9?",
  ].filter((x, i, a) => a.indexOf(x) === i);
  if (suggestions.length < 4) suggestions.push("¿Qué ejercicio me recomiendas?");

  const score100 = r.total.score100;
  return {
    analysisId: input.analysisId,
    stroke: input.strokeName,
    videoUrl: input.videoUrl,
    photoUrl: input.photoUrl,
    contactT: input.contactT,
    overall10: input.overall !== null ? Number(input.overall) : score100 === null ? null : Math.round(score100) / 10,
    band: bandOf(score100, bands),
    partial: r.total.partial && score100 !== null ? { evaluated: r.total.maxEvaluated } : null,
    objective: r.card?.objective?.trim() || firstSentence(input.guideObjective),
    sections,
    strengths,
    improvements,
    coachTip,
    warnings: input.gno
      ? playerWarnings({ total: r.total, overall_confidence: Number(r.overall_confidence ?? 0), gno: { capture: { quality: input.gno.capture.quality, optimal: input.gno.capture.optimal } }, matches_stroke: r.matches_stroke ?? null })
      : [],
    times: [...times],
    suggestions: suggestions.slice(0, 4),
  };
}

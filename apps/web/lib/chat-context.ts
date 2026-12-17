import "server-only";

import { MIN_ANSWER_SCORE, POINTS_KEYS, POINTS_MAX, POINTS_NAMES, searchKnowledge } from "@playnex/core";
import type { aiChatStream } from "./ai-openai";
import type { createClient } from "./supabase/server";
import { knowledgeDocs, playerContext } from "./vision";
import { parseStoredReview, videoSheets, visionMemory } from "./vision-visual";

/**
 * Contexto de los chats (Entrenador IA y «Pregunta sobre tu golpe»), separado en:
 *  1. memoria GENERAL aprobada de GNOHUB (metodología, conocimientos, instrucciones);
 *  2. memoria PERSONAL del jugador (nivel, mano, objetivos, sus evaluaciones anteriores);
 *  3. información del ANÁLISIS (evaluación guardada, mediciones, correcciones aprobadas).
 * El contexto de cada conversación (historial) lo pone la ruta del chat.
 */
type DB = Awaited<ReturnType<typeof createClient>>;
type Knowledge = Parameters<typeof aiChatStream>[0]["knowledge"];
export type AnalysisRef = { id: string; user_id: string; keyframes_path: string | null; contact_t: number | null; stroke: string; laterality: string | null; perspective: number | null };

/** Preguntas que necesitan mirar el vídeo (solo entonces se adjuntan los fotogramas). */
export const VISUAL_Q = /\b(v[ií]deo|fotogramas?|se ve|mira(r)?|en qu[eé] momento|instante|pies|codo|mu[ñn]eca|hombro|cadera|rodillas?|apoyos?|demasiado (tarde|pronto))\b/i;

const fmtT = (t: number) => (Math.abs(t) < 0.005 ? "IMPACTO" : `${t < 0 ? "-" : "+"}${Math.abs(t).toFixed(2).replace(".", ",")} s`);

/** Memoria personal del jugador (solo para adaptar explicaciones; nunca cambia puntuaciones). */
export async function playerMemory(supabase: DB, userId: string): Promise<string[]> {
  const context: string[] = [];
  try {
    const p = await playerContext(supabase, userId);
    context.push(
      `Nivel ${p.level.toFixed(2)}${p.age ? `, ${p.age} años` : ""}${p.dominantHand ? `, ${p.dominantHand === "left" ? "zurdo" : "diestro"}` : ""}` +
        (p.profile ? `, ${p.profile.experience_years ?? "?"} años jugando, objetivos: ${(p.profile.goals ?? []).join(", ") || "—"}` : "") +
        ". El nivel solo sirve para adaptar explicaciones y ejercicios, nunca para cambiar puntuaciones.",
    );
    const { data: evals } = await supabase
      .from("vision_evaluations")
      .select("overall, issues, strengths, areas, created_at, vision_analyses!inner(superseded_by, stroke, vision_videos(stroke))")
      .eq("user_id", userId)
      .is("vision_analyses.superseded_by", null)
      .order("created_at", { ascending: false })
      .limit(10);
    for (const e of (evals ?? []) as unknown as {
      overall: number | null;
      issues: { label: string }[];
      strengths: { label: string }[];
      areas: { code: string; name: string; score: number | null }[];
      created_at: string;
      vision_analyses: { stroke: string | null; vision_videos: { stroke: string | null } | null } | null;
    }[]) {
      const stroke = e.vision_analyses?.stroke ?? e.vision_analyses?.vision_videos?.stroke ?? "golpe";
      const pts = e.areas.filter((a) => a.code.startsWith("pts_") && a.score !== null).map((a) => `${a.name.replace(/\s*\(.*$/, "")} ${a.score}/10`);
      context.push(
        `Análisis ${e.created_at.slice(0, 10)} · ${stroke}: nota ${e.overall ?? "—"}/10${pts.length ? ` (${pts.join(", ")})` : ""}. A mejorar: ${e.issues.map((i) => i.label).slice(0, 4).join("; ") || "—"}. Puntos fuertes: ${e.strengths.map((i) => i.label).slice(0, 3).join("; ") || "—"}.`,
      );
    }
  } catch {
    /* sin contexto: la IA responde igualmente */
  }
  return context;
}

/** Memoria general aprobada de GNOHUB relacionada con la pregunta. */
export async function gnohubMemory(supabase: DB, message: string, stroke: string | null): Promise<{ knowledge: Knowledge; instructions: string }> {
  const knowledge: Knowledge = [];
  let instructions = "";
  try {
    const docs = await knowledgeDocs(supabase);
    const byId = new Map(docs.map((d) => [d.id, d]));
    const q = stroke ? `${message} ${stroke.replace(/_/g, " ")}` : message;
    for (const h of searchKnowledge(q, docs, 3).filter((x) => x.score >= MIN_ANSWER_SCORE)) {
      knowledge.push({ title: h.title, body: (byId.get(h.id)?.text ?? h.snippet).slice(0, 4000), kind: "playnex", ref: h.id, url: null });
    }
    const { data } = await supabase.rpc("ai_chat_context", { p_q: message });
    const ctx = (data ?? {}) as { instructions?: string; knowledge?: { title: string; body: string; source: string; origin_url: string | null }[] };
    instructions = ctx.instructions ?? "";
    for (const k of ctx.knowledge ?? []) knowledge.push({ title: k.title, body: k.body, kind: k.source === "external" ? "approved_external" : "own", ref: k.title, url: k.origin_url });
  } catch {
    /* sin memoria: responde igualmente */
  }
  return { knowledge, instructions };
}

/** Información del análisis para su chat: la evaluación GUARDADA (sin volver a evaluar el vídeo). */
export async function analysisChatContext(
  supabase: DB,
  analysis: AnalysisRef,
  message: string,
  forceLook: boolean,
): Promise<NonNullable<Parameters<typeof aiChatStream>[0]["analysis"]>> {
  const [{ data: rev }, { data: ev }, { data: mets }, mem] = await Promise.all([
    supabase.from("ai_analysis_reviews").select("content").eq("analysis_id", analysis.id).eq("kind", "visual").maybeSingle(),
    supabase.from("vision_evaluations").select("overall").eq("analysis_id", analysis.id).maybeSingle(),
    supabase.from("vision_metrics").select("code, value, unit, kind").eq("analysis_id", analysis.id),
    visionMemory(supabase, analysis.stroke, analysis.stroke.replace(/_/g, " "), null).catch(() => null),
  ]);
  const { points } = parseStoredReview(rev?.content);
  let raw: Record<string, unknown> = {};
  try {
    raw = rev?.content ? (JSON.parse(rev.content) as Record<string, unknown>) : {};
  } catch {
    raw = {};
  }
  const lines: string[] = [];
  lines.push(`Golpe: ${analysis.stroke.replace(/_/g, " ")} · mano: ${analysis.laterality === "left" ? "zurdo" : analysis.laterality === "right" ? "diestro" : "—"} · perspectiva: ${analysis.perspective ?? "—"}°`);
  lines.push(`Nota global: ${ev?.overall ?? "sin nota"}/10`);
  if (points) {
    lines.push(`Puntuaciones (máximos originales): ${POINTS_KEYS.map((k) => `${POINTS_NAMES[k]} ${points.total.byKey[k] ?? "no evaluable"}/${POINTS_MAX[k]}`).join("; ")}. Evaluable: ${points.total.maxEvaluated}/100.`);
  }
  // Evaluación estructurada completa (justificaciones, evidencias, errores, fortalezas, limitaciones)
  const keep = ["points", "v2", "card", "gno", "checks", "stroke_check", "perspective_seen", "overall_confidence", "summary"];
  lines.push(JSON.stringify(Object.fromEntries(keep.filter((k) => k in raw).map((k) => [k, raw[k]]))).slice(0, 40000));
  const ms = ((mets ?? []) as { code: string; value: number | null; unit: string; kind: string }[]).filter((m) => m.value !== null && m.kind !== "not_evaluable");
  if (ms.length) lines.push(`Mediciones corporales (únicos números válidos): ${ms.map((m) => `${m.code} ${m.value} ${m.unit} (${m.kind === "measured" ? "medido" : "estimado"})`).join("; ")}`);
  if (mem?.profile) lines.push(`Perfil del golpe: objetivo ${mem.profile.objective}`);
  if (mem?.corrections.length) lines.push(`Correcciones aprobadas de entrenadores para este golpe: ${mem.corrections.map((c) => `${c.item_label ?? ""} → ${c.modified_text ?? c.verdict}`).join("; ")}`);
  // Etiquetas de fotogramas que existen (para citar instantes sin inventarlos)
  const labels = new Set<string>(["IMPACTO"]);
  const ev2 = raw.points as Record<string, { evidence?: { t: number | null }[] }> | undefined;
  for (const k of Object.keys(ev2 ?? {})) for (const e of ev2?.[k]?.evidence ?? []) if (typeof e.t === "number") labels.add(fmtT(e.t));
  // Fotogramas solo si la pregunta necesita mirar el vídeo
  const look = forceLook || VISUAL_Q.test(message);
  const images = look ? await videoSheets(supabase, analysis.keyframes_path).catch(() => []) : [];
  return { context: lines.join("\n"), images, labels: [...labels] };
}

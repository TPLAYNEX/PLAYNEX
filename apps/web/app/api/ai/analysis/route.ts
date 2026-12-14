import { checkPositions, RETIRED_AREAS } from "@playnex/core";
import { claudeConfig, claudeStream, NAMING, type ClaudeContent } from "@/lib/ai-claude";
import { getUser } from "@/lib/auth";
import { coachMethodology, playerContext, strokeGuides, type StoredEvaluation } from "@/lib/vision";

/**
 * La IA (Claude) comenta un análisis de Vision: recibe la foto del impacto y los datos REALES
 * medidos (notas, posiciones, puntos fuertes y a mejorar) y explica qué hacer para mejorar,
 * según la metodología del entrenador o la nuestra. Se guarda para no pedirlo (ni pagarlo) dos veces.
 */
export async function POST(request: Request) {
  if (!claudeConfig()) return Response.json({ error: "ai_offline" }, { status: 503 });
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { analysisId?: unknown };
  const id = typeof body.analysisId === "string" && /^[0-9a-f-]{36}$/i.test(body.analysisId) ? body.analysisId : null;
  if (!id) return Response.json({ error: "generic" }, { status: 400 });

  // Ya hecho: no se vuelve a pedir
  const { data: saved } = await supabase.from("ai_analysis_reviews").select("content").eq("analysis_id", id).maybeSingle();
  if (saved) return Response.json({ error: "exists" }, { status: 409 });

  // Solo se ve lo que los permisos dejan ver (el dueño y su entrenador)
  const { data: analysis } = await supabase
    .from("vision_analyses")
    .select("id, impact_frame_path, frames_with_player, vision_videos(user_id, stroke, camera_view)")
    .eq("id", id)
    .maybeSingle();
  if (!analysis) return Response.json({ error: "notFound" }, { status: 404 });
  const video = analysis.vision_videos as unknown as { user_id: string; stroke: string | null; camera_view: string };

  const [{ data: evalData }, { data: metricsData }] = await Promise.all([
    supabase.from("vision_evaluations").select("*").eq("analysis_id", id).maybeSingle(),
    supabase.from("vision_metrics").select("code, value, unit, kind").eq("analysis_id", id),
  ]);
  const ev = evalData as StoredEvaluation | null;
  const metrics = (metricsData ?? []) as { code: string; value: number | null; unit: string; kind: "measured" | "estimated" | "not_evaluable" }[];

  // Guía del golpe: la del entrenador si la ha personalizado; si no, la nuestra
  const base = video.stroke ? (await strokeGuides(supabase)).find((g) => g.stroke === video.stroke) : undefined;
  const { data: customRows } = video.stroke
    ? await supabase.rpc("vision_custom_guide", { p_player_id: video.user_id, p_stroke: video.stroke })
    : { data: null };
  const custom = ((customRows ?? []) as { coach_name: string; steps: unknown; positions: unknown; objective: string | null }[])[0] ?? null;
  const guide = base && custom ? { ...base, steps: custom.steps as typeof base.steps, positions: custom.positions as typeof base.positions, objective: custom.objective ?? base.objective } : base;
  const checks = guide ? checkPositions(guide.positions, metrics) : [];

  const lines: string[] = [];
  lines.push(`Golpe: ${guide?.name ?? video.stroke ?? "sin identificar"} · cámara: ${video.camera_view}`);
  if (guide?.objective) lines.push(`Objetivo del golpe: ${guide.objective}`);
  if (guide?.steps.length) lines.push(`Pasos del golpe (${custom ? `metodología del entrenador ${custom.coach_name}` : "nuestra metodología"}):\n${guide.steps.map((s, i) => `${i + 1}. ${s.title}${s.detail ? `: ${s.detail}` : ""}`).join("\n")}`);
  if (ev) {
    lines.push(`Nota global: ${ev.overall ?? "no evaluable"}/10`);
    const areas = ev.areas.filter((a) => !RETIRED_AREAS.includes(a.code) && a.score !== null);
    if (areas.length) lines.push(`Notas por área: ${areas.map((a) => `${a.name} ${a.score}/10`).join("; ")}`);
    const inds = (ev.indicators ?? []).filter((i) => i.score !== null);
    if (inds.length) lines.push(`Indicadores: ${inds.map((i) => `${i.name} ${i.score}/10 (${i.kind === "measured" ? "medido" : "estimado"})`).join("; ")}`);
    if (ev.strengths.length) lines.push(`Puntos fuertes: ${ev.strengths.map((s) => s.label).join("; ")}`);
    if (ev.issues.length) lines.push(`A mejorar (por prioridad): ${ev.issues.map((s) => s.label).join("; ")}`);
  }
  const evaluated = checks.filter((c) => c.status === "ok" || c.status === "improve");
  if (evaluated.length) lines.push(`Posiciones comprobadas en el vídeo:\n${evaluated.map((c) => `- ${c.phase}: ${c.cue} → ${c.status === "ok" ? "bien" : "a mejorar"}${c.improve ? ` (cómo corregir según el entrenador: ${c.improve})` : ""}`).join("\n")}`);
  const notEval = checks.filter((c) => c.status === "not_evaluable").length;
  if (notEval) lines.push(`${notEval} posiciones no se pudieron medir en este vídeo (no las valores).`);

  // Datos del jugador
  try {
    const p = await playerContext(supabase, video.user_id);
    lines.push(`Jugador: nivel ${p.level.toFixed(2)}${p.dominantHand ? `, ${p.dominantHand === "left" ? "zurdo" : "diestro"}` : ""}${p.age ? `, ${p.age} años` : ""}`);
  } catch {
    /* sin datos del jugador */
  }
  const coach = await coachMethodology(supabase, video.user_id).catch(() => null);

  // Foto del momento del impacto (si la hay), para que la IA la mire
  const content: Exclude<ClaudeContent, string> = [];
  if (analysis.impact_frame_path) {
    const { data: blob } = await supabase.storage.from("vision-frames").download(analysis.impact_frame_path as string);
    if (blob && blob.size < 1_800_000) {
      const b64 = Buffer.from(await blob.arrayBuffer()).toString("base64");
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } });
    }
  }
  content.push({
    type: "text",
    text:
      `${content.length ? "La imagen es el fotograma del momento del impacto. " : "No hay foto del impacto. "}` +
      `Datos medidos por el análisis de vídeo:\n${lines.join("\n")}\n\n` +
      "Explícame mi golpe y cómo mejorarlo.",
  });

  const system = [
    "Eres el entrenador virtual de PLAYNEX Vision (pádel). Comentas el análisis de un golpe para el jugador, en español, cercano, claro y práctico.",
    "Usa SOLO los datos medidos que se te dan y lo que se ve en la foto. No inventes medidas, ángulos ni notas. Si algo no se pudo medir, no lo valores. Si la foto no deja ver algo con claridad, dilo.",
    "Estructura: 1) Resumen en 2-3 frases. 2) Lo que haces bien. 3) Lo más importante a corregir (máximo 3), explicado según los pasos del golpe. 4) Ejercicios concretos para practicarlo (2-4, con series o tiempo orientativos). 5) Un consejo para el próximo vídeo si la grabación limita el análisis.",
    "Prioridad: la metodología del entrenador (si la hay) y después nuestra metodología; tu conocimiento solo como complemento.",
    NAMING,
    "No des diagnósticos médicos. Usa listas cortas y negritas solo en lo importante.",
    coach ? `Metodología del entrenador «${coach.name}»:\n${coach.text}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const model = claudeConfig()!.model;
  const stream = await claudeStream({
    system,
    messages: [{ role: "user", content }],
    webSearch: false,
    maxTokens: 1600,
    status: "thinking",
    onDone: async (text) => {
      await supabase.from("ai_analysis_reviews").insert({ analysis_id: id, content: text.slice(0, 20000), model });
    },
  });
  if (!stream) return Response.json({ error: "ai_offline" }, { status: 503 });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" },
  });
}

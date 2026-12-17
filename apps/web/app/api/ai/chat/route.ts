import type { AiSource } from "@/lib/ai-types";
import { aiChatStream, aiConfig } from "@/lib/ai-openai";
import { getUser } from "@/lib/auth";
import { analysisChatContext, gnohubMemory, playerMemory, type AnalysisRef } from "@/lib/chat-context";
import { coachMethodology } from "@/lib/vision";

/**
 * Chat con OpenAI (la única IA de GNOHUB), con respuesta en directo:
 *  - ENTRENADOR IA (general): cualquier pregunta de pádel, con la memoria de GNOHUB y la memoria
 *    personal del jugador (nivel, objetivos, evaluaciones anteriores por apartado).
 *  - «PREGUNTA SOBRE TU GOLPE» (analysisId): usa la evaluación estructurada GUARDADA de ese análisis
 *    (no se vuelve a evaluar el vídeo); solo adjunta los fotogramas si la pregunta necesita mirarlo.
 * Cada usuario solo ve sus conversaciones (RLS). Límite diario por tipo (Administración → IA).
 * Coste separado por tipo: chat_general / chat_analysis.
 */

export async function POST(request: Request) {
  if (!aiConfig("chat")) return Response.json({ error: "ai_offline" }, { status: 503 });
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    message?: unknown;
    conversationId?: unknown;
    analysisId?: unknown;
    web?: unknown;
    context?: unknown;
    regenerate?: unknown;
    look?: unknown;
  };
  const regenerate = body.regenerate === true;
  let message = typeof body.message === "string" ? body.message.trim().slice(0, 12000) : "";
  if (!regenerate && message.length < 2) return Response.json({ error: "vision_question_short" }, { status: 400 });
  const web = body.web === "on" || body.web === "off" ? body.web : "auto";
  const analysisId = typeof body.analysisId === "string" && /^[0-9a-f-]{36}$/i.test(body.analysisId) ? body.analysisId : null;

  // Límite diario por tipo de chat (configurable)
  const { data: pub } = await supabase.rpc("ai_public_settings");
  const limits = ((pub ?? {}) as { ai_limits?: { chat_daily?: number; analysis_chat_daily?: number } }).ai_limits ?? {};
  const limit = analysisId ? Number(limits.analysis_chat_daily) || 30 : Number(limits.chat_daily) || Number(process.env.AI_DAILY_LIMIT) || 40;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await supabase
    .from("ai_calls")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("task", analysisId ? "chat_analysis" : "chat_general")
    .gte("created_at", since);
  if ((count ?? 0) >= limit) return Response.json({ error: "vision_rate_limited" }, { status: 429 });

  // Análisis: solo si el usuario puede verlo (RLS: el dueño; su entrenador vinculado también lo ve)
  let analysis: AnalysisRef | null = null;
  if (analysisId) {
    const { data } = await supabase
      .from("vision_analyses")
      .select("id, user_id, keyframes_path, contact_t, vision_videos(stroke, laterality, perspective_deg)")
      .eq("id", analysisId)
      .maybeSingle();
    if (!data || data.user_id !== user.id) return Response.json({ error: "notFound" }, { status: 404 });
    const v = data.vision_videos as unknown as { stroke: string | null; laterality: string | null; perspective_deg: number | null } | null;
    analysis = { id: data.id, user_id: data.user_id, keyframes_path: data.keyframes_path, contact_t: data.contact_t === null ? null : Number(data.contact_t), stroke: v?.stroke ?? "", laterality: v?.laterality ?? null, perspective: v?.perspective_deg ?? null };
  }

  // Conversación: la indicada, la del análisis (una por análisis) o una nueva
  let conversationId = typeof body.conversationId === "string" && /^[0-9a-f-]{36}$/i.test(body.conversationId) ? body.conversationId : null;
  if (conversationId) {
    const { data } = await supabase.from("ai_conversations").select("id, analysis_id").eq("id", conversationId).maybeSingle();
    if (!data || (data.analysis_id ?? null) !== (analysisId ?? null)) conversationId = null;
  }
  if (!conversationId && analysisId) {
    const { data } = await supabase.from("ai_conversations").select("id").eq("analysis_id", analysisId).order("created_at").limit(1).maybeSingle();
    conversationId = data?.id ?? null;
  }
  let history: { role: string; content: string }[] = [];
  if (conversationId) {
    const { data } = await supabase.from("ai_messages").select("id, role, content").eq("conversation_id", conversationId).order("id", { ascending: false }).limit(40);
    const rows = ((data ?? []) as { id: number; role: string; content: string }[]).reverse();
    if (regenerate) {
      // Regenerar: se quita la última respuesta y se vuelve a responder a la última pregunta
      const lastA = [...rows].reverse().find((r) => r.role === "assistant");
      const lastU = [...rows].reverse().find((r) => r.role === "user");
      if (!lastU) return Response.json({ error: "generic" }, { status: 400 });
      if (lastA && lastA.id > lastU.id) await supabase.from("ai_messages").delete().eq("id", lastA.id);
      message = lastU.content;
      history = rows.filter((r) => r.id < lastU.id);
    } else history = rows;
  } else {
    if (regenerate) return Response.json({ error: "generic" }, { status: 400 });
    const { data } = await supabase
      .from("ai_conversations")
      .insert({ title: analysisId ? "Pregunta sobre tu golpe" : message.replace(/\s+/g, " ").slice(0, 80), analysis_id: analysisId })
      .select("id")
      .single();
    conversationId = data?.id ?? null;
  }
  if (conversationId && !regenerate) {
    await supabase.from("ai_messages").insert({ conversation_id: conversationId, role: "user", content: message });
    await supabase.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
  }

  // Memoria personal del jugador, memoria de GNOHUB y (si es de un análisis) su evaluación guardada
  const intro = typeof body.context === "string" ? body.context.trim().slice(0, 4000) : "";
  const context = [...(intro ? [`El chat empezó con este resumen del golpe que el jugador acaba de analizar:\n${intro}`] : []), ...(await playerMemory(supabase, user.id))];
  const { knowledge, instructions } = await gnohubMemory(supabase, message, analysis?.stroke ?? null);
  const analysisCtx = analysis ? await analysisChatContext(supabase, analysis, message, body.look === true) : null;

  const coach = await coachMethodology(supabase, user.id).catch(() => null);
  const upstreamBody = await aiChatStream(
    { message, history, instructions, knowledge, coach, player: context.join("\n"), web, analysis: analysisCtx },
    { supabase, userId: user.id, task: analysisId ? "chat_analysis" : "chat_general", analysisId, debug: { conversation: conversationId, regenerate } },
    request.signal,
  );
  if (!upstreamBody) return Response.json({ error: "ai_offline" }, { status: 503 });

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstreamBody.getReader();
  let answer = "";
  let sources: AiSource[] = [];
  let buffer = "";

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(`event: conversation\ndata: ${JSON.stringify(conversationId)}\n\n`));
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          controller.enqueue(value);
          buffer += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, i);
            buffer = buffer.slice(i + 2);
            const ev = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (!ev || data === undefined) continue;
            try {
              const v = JSON.parse(data);
              if (ev === "token") answer += v;
              if (ev === "sources") sources = v;
            } catch {
              /* bloque incompleto */
            }
          }
        }
      } catch {
        try {
          controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ message: "stream" })}\n\n`));
        } catch {
          /* el navegador se ha ido */
        }
      } finally {
        // Se guarda lo respondido (también si el usuario pulsó «Detener»)
        if (conversationId && answer) {
          await supabase
            .from("ai_messages")
            .insert({ conversation_id: conversationId, role: "assistant", content: answer.slice(0, 40000), sources })
            .then(() => null, () => null);
        }
        try {
          controller.close();
        } catch {
          /* ya cerrado */
        }
      }
    },
    cancel() {
      void reader.cancel();
    },
  });

  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" },
  });
}

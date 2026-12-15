import { MIN_ANSWER_SCORE, searchKnowledge } from "@playnex/core";
import { aiGateway, type AiSource } from "@/lib/ai-gateway";
import { claudeChatStream, claudeConfig } from "@/lib/ai-claude";
import { getUser } from "@/lib/auth";
import { coachMethodology, knowledgeDocs, playerContext } from "@/lib/vision";

/** Preguntas al día por usuario cuando responde Claude (servicio de pago). AI_DAILY_LIMIT lo cambia. */
const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 40;

/**
 * Chat con la IA: guarda la conversación (solo la ve su dueño), añade los datos del jugador
 * (perfil y análisis de Vision) y reenvía la respuesta según se genera. Responde el servidor
 * propio (Qwen) o Claude (API de Anthropic) según lo que esté configurado.
 */
export async function POST(request: Request) {
  const gw = aiGateway();
  const useClaude = Boolean(claudeConfig()) && process.env.AI_PROVIDER !== "own";
  if (!gw && !useClaude) return Response.json({ error: "ai_offline" }, { status: 503 });
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { message?: unknown; conversationId?: unknown; web?: unknown; context?: unknown };
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 4000) : "";
  if (message.length < 2) return Response.json({ error: "vision_question_short" }, { status: 400 });
  const web = body.web === "on" || body.web === "off" ? body.web : "auto";

  if (useClaude) {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await supabase
      .from("ai_messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("role", "user")
      .gte("created_at", since);
    if ((count ?? 0) >= DAILY_LIMIT) return Response.json({ error: "vision_rate_limited" }, { status: 429 });
  }

  // Conversación (nueva o la que ya estaba abierta)
  let conversationId = typeof body.conversationId === "string" && /^[0-9a-f-]{36}$/i.test(body.conversationId) ? body.conversationId : null;
  let history: { role: string; content: string }[] = [];
  if (conversationId) {
    const { data } = await supabase.from("ai_messages").select("role, content").eq("conversation_id", conversationId).order("id", { ascending: false }).limit(10);
    history = (data ?? []).reverse();
  } else {
    const { data } = await supabase.from("ai_conversations").insert({ title: message.slice(0, 120) }).select("id").single();
    conversationId = data?.id ?? null;
  }
  if (conversationId) await supabase.from("ai_messages").insert({ conversation_id: conversationId, role: "user", content: message });

  // Datos del jugador que la IA puede relacionar con sus respuestas
  const context: string[] = [];
  // Si el chat empezó con el resumen de un golpe analizado, la pregunta seguramente va de ese golpe
  const intro = typeof body.context === "string" ? body.context.trim().slice(0, 4000) : "";
  if (intro) context.push(`El chat empezó con este resumen del golpe que el jugador acaba de analizar (sus preguntas seguramente van de este golpe):\n${intro}`);
  try {
    const p = await playerContext(supabase, user.id);
    context.push(
      `Nivel ${p.level.toFixed(2)}${p.age ? `, ${p.age} años` : ""}${p.dominantHand ? `, ${p.dominantHand === "left" ? "zurdo" : "diestro"}` : ""}` +
        (p.profile ? `, ${p.profile.experience_years ?? "?"} años jugando, objetivos: ${(p.profile.goals ?? []).join(", ") || "—"}` : ""),
    );
    const { data: evals } = await supabase
      .from("vision_evaluations")
      .select("overall, issues, strengths, created_at, vision_analyses(vision_videos(stroke))")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(5);
    for (const e of (evals ?? []) as unknown as {
      overall: number | null;
      issues: { label: string }[];
      strengths: { label: string }[];
      created_at: string;
      vision_analyses: { vision_videos: { stroke: string | null } | null } | null;
    }[]) {
      const stroke = e.vision_analyses?.vision_videos?.stroke ?? "golpe";
      context.push(
        `Análisis ${e.created_at.slice(0, 10)} · ${stroke}: nota ${e.overall ?? "—"}/10. A mejorar: ${e.issues.map((i) => i.label).join("; ") || "—"}. Puntos fuertes: ${e.strengths.map((i) => i.label).join("; ") || "—"}.`,
      );
    }
  } catch {
    /* sin contexto: la IA responde igualmente */
  }

  let upstreamBody: ReadableStream<Uint8Array> | null = null;
  if (useClaude) {
    // Memoria base: metodología de PuntoLab y conocimientos aprobados desde el panel de admin
    const knowledge: Parameters<typeof claudeChatStream>[0]["knowledge"] = [];
    let instructions = "";
    try {
      const docs = await knowledgeDocs(supabase);
      const byId = new Map(docs.map((d) => [d.id, d]));
      for (const h of searchKnowledge(message, docs, 3).filter((x) => x.score >= MIN_ANSWER_SCORE)) {
        knowledge.push({ title: h.title, body: (byId.get(h.id)?.text ?? h.snippet).slice(0, 4000), kind: "playnex", ref: h.id, url: null });
      }
      const { data } = await supabase.rpc("ai_chat_context", { p_q: message });
      const ctx = (data ?? {}) as { instructions?: string; knowledge?: { title: string; body: string; source: string; origin_url: string | null }[] };
      instructions = ctx.instructions ?? "";
      for (const k of ctx.knowledge ?? []) {
        knowledge.push({ title: k.title, body: k.body, kind: k.source === "external" ? "approved_external" : "own", ref: k.title, url: k.origin_url });
      }
    } catch {
      /* sin memoria: responde igualmente */
    }
    const coach = await coachMethodology(supabase, user.id).catch(() => null);
    upstreamBody = await claudeChatStream({ message, history, instructions, knowledge, coach, player: context.join("\n"), web });
  }
  // Servidor propio: si es el elegido, o como respaldo si Claude no responde
  if (!upstreamBody && gw) {
    const upstream = await fetch(`${gw.url}/v1/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${gw.token}`, "content-type": "application/json" },
      body: JSON.stringify({ user_id: user.id, message, history, player_context: context.join("\n"), web }),
    }).catch(() => null);
    upstreamBody = upstream?.ok ? upstream.body : null;
  }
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
          // Se va leyendo también aquí para guardar la respuesta completa al final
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
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ message: "stream" })}\n\n`));
      } finally {
        if (conversationId && answer) {
          await supabase
            .from("ai_messages")
            .insert({ conversation_id: conversationId, role: "assistant", content: answer.slice(0, 40000), sources })
            .then(() => null, () => null);
        }
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" },
  });
}

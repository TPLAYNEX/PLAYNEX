import { aiGateway, type AiSource } from "@/lib/ai-gateway";
import { getUser } from "@/lib/auth";
import { playerContext } from "@/lib/vision";

/**
 * Chat con la IA propia: guarda la conversación (solo la ve su dueño), añade los datos del
 * jugador (perfil y análisis de Vision) y reenvía la respuesta de Qwen según se genera.
 */
export async function POST(request: Request) {
  const gw = aiGateway();
  if (!gw) return Response.json({ error: "ai_offline" }, { status: 503 });
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { message?: unknown; conversationId?: unknown; web?: unknown };
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 4000) : "";
  if (message.length < 2) return Response.json({ error: "vision_question_short" }, { status: 400 });
  const web = body.web === "on" || body.web === "off" ? body.web : "auto";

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

  const upstream = await fetch(`${gw.url}/v1/chat`, {
    method: "POST",
    headers: { authorization: `Bearer ${gw.token}`, "content-type": "application/json" },
    body: JSON.stringify({ user_id: user.id, message, history, player_context: context.join("\n"), web }),
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) return Response.json({ error: "ai_offline" }, { status: 503 });

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstream.body.getReader();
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

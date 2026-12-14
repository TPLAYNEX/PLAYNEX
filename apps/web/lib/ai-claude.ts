import "server-only";

import type { AiSource } from "./ai-types";

/**
 * Chat con Claude (API de Anthropic, servicio de pago aprobado por el propietario para probarlo).
 * Se activa solo con el secreto ANTHROPIC_API_KEY y entonces responde Claude; el servidor propio
 * (AI_GATEWAY_URL) queda de respaldo. Con AI_PROVIDER=own responde siempre el servidor propio.
 *
 * Emite los mismos eventos que el servidor propio (status, sources, token, done, error), así el
 * chat de la web no necesita saber quién responde.
 */
export function claudeConfig(): { key: string; model: string } | null {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  return { key, model: process.env.AI_CLAUDE_MODEL || "claude-sonnet-5-5" };
}

export type ClaudeChatInput = {
  message: string;
  history: { role: string; content: string }[];
  /** Instrucciones del propietario (panel Admin → IA propia). */
  instructions: string;
  /** Memoria base: metodología de PLAYNEX y conocimientos aprobados relacionados. */
  knowledge: { title: string; body: string; kind: AiSource["kind"]; ref: string; url: string | null }[];
  /** Metodología del entrenador del jugador, si la hay. */
  coach: { name: string; text: string } | null;
  /** Datos del jugador y sus últimos análisis de Vision. */
  player: string;
  web: "auto" | "on" | "off";
};

const BASE_RULES = [
  "Eres el asistente de PLAYNEX, plataforma de pádel. Responde en el idioma del usuario, claro, práctico y bien ordenado (pasos o listas cortas cuando ayuden).",
  "Puedes responder cualquier duda (técnica, táctica, preparación física, coordinación, prevención de lesiones, reglamento, material…).",
  "PRIORIDAD: 1) la metodología del entrenador del jugador, si la hay; 2) la memoria base de PLAYNEX; 3) tu conocimiento y la búsqueda en internet como complemento. Si algo de fuera contradice la memoria base, manda la memoria base y dilo.",
  "Cuando uses la memoria base, dilo («Según la metodología de PLAYNEX…»). Cuando uses internet, cita la fuente con su enlace. Para afirmaciones científicas busca estudios (PubMed, revistas deportivas) y cítalos; si no encuentras evidencia, dilo.",
  "Relaciona la respuesta con los datos y análisis del jugador cuando venga al caso. No inventes datos del jugador.",
  "No des diagnósticos médicos: ante dolor o lesión, recomienda acudir a un profesional sanitario.",
].join("\n");

function systemPrompt(i: ClaudeChatInput): string {
  const parts = [BASE_RULES];
  if (i.instructions.trim()) parts.push(`Instrucciones del propietario de PLAYNEX:\n${i.instructions.trim()}`);
  if (i.coach) parts.push(`Metodología del entrenador «${i.coach.name}»:\n${i.coach.text}`);
  parts.push(
    i.knowledge.length
      ? `Memoria base de PLAYNEX relacionada con la pregunta:\n${i.knowledge.map((k) => `## ${k.title}\n${k.body}`).join("\n\n")}`
      : "Memoria base de PLAYNEX: no hay nada guardado sobre esta pregunta.",
  );
  parts.push(`Datos del jugador:\n${i.player || "(sin datos)"}`);
  if (i.web === "on") parts.push("El usuario ha pedido buscar también en internet: haz al menos una búsqueda.");
  if (i.web === "off") parts.push("El usuario ha pedido no buscar en internet.");
  return parts.join("\n\n");
}

type ClaudeEvent = {
  type?: string;
  content_block?: { type?: string; content?: { type?: string; url?: string; title?: string }[] | unknown };
  delta?: { type?: string; text?: string };
  error?: { type?: string };
};

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** Devuelve un flujo SSE con la respuesta de Claude, o null si la API no responde. */
export async function claudeChatStream(i: ClaudeChatInput): Promise<ReadableStream<Uint8Array> | null> {
  const cfg = claudeConfig();
  if (!cfg) return null;
  const messages = [
    ...i.history
      .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.slice(0, 8000) })),
    { role: "user", content: i.message },
  ];
  // La API exige empezar por «user» y alternar: se quitan los mensajes que lo rompan
  while (messages.length > 1 && messages[0]!.role !== "user") messages.shift();
  const clean = messages.filter((m, idx) => idx === 0 || m.role !== messages[idx - 1]!.role);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cfg.key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 2000,
      stream: true,
      system: systemPrompt(i),
      messages: clean,
      ...(i.web === "off" ? {} : { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }] }),
    }),
  }).catch(() => null);
  if (!res?.ok || !res.body) {
    if (res) console.error("claude_chat", res.status, (await res.text().catch(() => "")).slice(0, 500));
    return null;
  }

  const base: AiSource[] = i.knowledge.map((k) => ({ kind: k.kind, ref: k.ref, title: k.title, url: k.url }));
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = res.body.getReader();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(sse(event, data)));
      const web = new Map<string, AiSource>();
      const sendSources = () => send("sources", [...base, ...web.values()]);
      if (base.length) sendSources();
      send("status", i.knowledge.length ? "memory" : "thinking");
      let buffer = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let n: number;
          while ((n = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, n);
            buffer = buffer.slice(n + 2);
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (!data) continue;
            let ev: ClaudeEvent;
            try {
              ev = JSON.parse(data);
            } catch {
              continue;
            }
            if (ev.type === "content_block_start") {
              const b = ev.content_block ?? {};
              const results = Array.isArray(b.content) ? (b.content as { type?: string; url?: string; title?: string }[]) : null;
              if (b.type === "server_tool_use") send("status", "web");
              if (b.type === "web_search_tool_result" && results) {
                for (const r of results) {
                  if (r?.type === "web_search_result" && r.url && !web.has(r.url)) {
                    web.set(r.url, { kind: "web", ref: r.url, title: String(r.title || r.url).slice(0, 200), url: r.url });
                  }
                }
                sendSources();
              }
            } else if (ev.type === "content_block_delta") {
              if (ev.delta?.type === "text_delta" && ev.delta.text) send("token", ev.delta.text);
            } else if (ev.type === "error") {
              send("error", { message: ev.error?.type ?? "claude" });
            }
          }
        }
        send("done", { provider: "claude" });
      } catch {
        send("error", { message: "stream" });
      } finally {
        controller.close();
      }
    },
  });
}

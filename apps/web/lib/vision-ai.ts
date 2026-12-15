import "server-only";

/**
 * IA para «¿Quieres aprender hoy?» — PREPARADA Y APAGADA.
 *
 * Solo se usa si el propietario lo aprueba (es un servicio de pago): hace falta
 *  1) el secreto ANTHROPIC_API_KEY en Cloudflare, y
 *  2) platform_settings.vision_ai = {"enabled": true}.
 * La IA redacta la respuesta; la metodología del entrenador (si la hay) y la base de PuntoLab
 * se le pasan como complemento y referencia, junto con los datos del jugador.
 */
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

export async function aiEnabled(supabase: DB): Promise<boolean> {
  if (!process.env.ANTHROPIC_API_KEY) return false;
  const { data } = await supabase.from("platform_settings").select("value").eq("key", "vision_ai").maybeSingle();
  return Boolean((data?.value as { enabled?: boolean } | null)?.enabled);
}

export type AiContext = {
  /** Metodología del entrenador (la suya si quien pregunta es entrenador, o la de su entrenador). */
  coach: { name: string; text: string } | null;
  /** Nuestra metodología (memoria base) relacionada con la pregunta. */
  base: { title: string; body: string }[];
  /** Datos del jugador (notas de sus análisis). */
  player: string;
};

/**
 * La IA desarrolla la respuesta con su conocimiento de pádel. La metodología del entrenador y la
 * base de PuntoLab sirven de complemento y referencia: si hablan del tema, la respuesta las sigue
 * (primero la del entrenador). No se inventan datos del jugador.
 */
export async function aiAnswer(question: string, ctx: AiContext): Promise<string | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const base = ctx.base.map((c) => `## ${c.title}\n${c.body}`).join("\n\n");
  const coach = ctx.coach ? `Metodología del entrenador «${ctx.coach.name}»:\n${ctx.coach.text}` : "(no hay metodología de entrenador)";
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.VISION_AI_MODEL ?? "claude-haiku-5-5",
      max_tokens: 900,
      system:
        "Eres el entrenador virtual de PuntoLab Vision (pádel). Responde en el idioma de la pregunta, de forma sencilla, práctica y bien explicada. " +
        "Desarrolla tú la respuesta con tu conocimiento de pádel. Usa como complemento y referencia la metodología que se te da: " +
        "si hay metodología del entrenador y trata el tema, síguela y menciónala; si no, apóyate en nuestra metodología (la memoria base). Llámala siempre «nuestra metodología», nunca «metodología PuntoLab». " +
        "Si lo que sabes contradice la metodología del entrenador, prevalece la del entrenador. " +
        "No inventes datos del jugador: usa solo los que se te dan. No des consejos médicos.",
      messages: [
        {
          role: "user",
          content: `${coach}\n\nNuestra metodología (memoria base):\n${base || "(nada relacionado)"}\n\nDatos del jugador:\n${ctx.player || "(sin datos)"}\n\nPregunta: ${question}`,
        },
      ],
    }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const json = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[] } | null;
  return json?.content?.find((c) => c.type === "text")?.text ?? null;
}

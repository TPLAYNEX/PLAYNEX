import "server-only";

/**
 * IA para «¿Quieres aprender hoy?» (respuesta escrita, sin directo).
 * Se usa solo si OpenAI está configurado (OPENAI_API_KEY) y el propietario la tiene activada
 * (platform_settings.vision_ai = {"enabled": true}). La IA redacta la respuesta; la metodología del
 * entrenador (si la hay) y la base de GNOHUB se le pasan como complemento y referencia.
 */
import { aiConfig, aiOnce, NAMING } from "@/lib/ai-openai";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

export async function aiEnabled(supabase: DB): Promise<boolean> {
  if (!aiConfig()) return false;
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

export async function aiAnswer(supabase: DB, userId: string, question: string, ctx: AiContext): Promise<string | null> {
  const base = ctx.base.map((c) => `## ${c.title}\n${c.body}`).join("\n\n");
  const coach = ctx.coach ? `Metodología del entrenador «${ctx.coach.name}»:\n${ctx.coach.text}` : "(no hay metodología de entrenador)";
  const res = await aiOnce({
    system: [
      "Eres el entrenador virtual de GNOHUB Vision (pádel). Responde en el idioma de la pregunta, de forma sencilla, práctica y bien explicada.",
      "Desarrolla tú la respuesta con tu conocimiento de pádel. Usa como complemento y referencia la metodología que se te da: si hay metodología del entrenador y trata el tema, síguela; si no, apóyate en nuestra metodología. Si lo que sabes contradice la metodología del entrenador, prevalece la del entrenador.",
      NAMING,
      "No inventes datos del jugador: usa solo los que se te dan. No des consejos médicos.",
    ].join("\n"),
    content: `${coach}\n\nNuestra metodología (memoria base):\n${base || "(nada relacionado)"}\n\nDatos del jugador:\n${ctx.player || "(sin datos)"}\n\nPregunta: ${question}`,
    maxTokens: 3000,
    effort: "low",
    log: { supabase, userId, task: "learn_answer", debug: { memory: ctx.base.map((b) => b.title) } },
  });
  return res?.text ?? null;
}

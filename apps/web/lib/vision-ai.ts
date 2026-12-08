import "server-only";

/**
 * IA para «¿Quieres aprender hoy?» — PREPARADA Y APAGADA.
 *
 * Solo se usa si el propietario lo aprueba (es un servicio de pago): hace falta
 *  1) el secreto ANTHROPIC_API_KEY en Cloudflare, y
 *  2) platform_settings.vision_ai = {"enabled": true}.
 * Responde únicamente con lo que hay en la memoria de PLAYNEX y los datos del jugador
 * (se le pasan como contexto); si la memoria no lo cubre, debe decirlo.
 */
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

export async function aiEnabled(supabase: DB): Promise<boolean> {
  if (!process.env.ANTHROPIC_API_KEY) return false;
  const { data } = await supabase.from("platform_settings").select("value").eq("key", "vision_ai").maybeSingle();
  return Boolean((data?.value as { enabled?: boolean } | null)?.enabled);
}

export async function aiAnswer(question: string, context: { title: string; body: string }[], playerData: string): Promise<string | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const memory = context.map((c) => `## ${c.title}\n${c.body}`).join("\n\n");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.VISION_AI_MODEL ?? "claude-haiku-5-5",
      max_tokens: 700,
      system:
        "Eres el asistente de PLAYNEX Vision (pádel). Responde en el idioma de la pregunta, de forma sencilla y práctica, " +
        "usando SOLO la memoria de metodología y los datos del jugador que se te dan. Si no lo cubren, dilo y no inventes. " +
        "No des consejos médicos.",
      messages: [{ role: "user", content: `Memoria PLAYNEX:\n${memory}\n\nDatos del jugador:\n${playerData || "(sin datos)"}\n\nPregunta: ${question}` }],
    }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const json = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[] } | null;
  return json?.content?.find((c) => c.type === "text")?.text ?? null;
}

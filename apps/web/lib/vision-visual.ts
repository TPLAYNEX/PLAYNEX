import "server-only";

import { parseVisualReview, type StrokeGuide, type VisualReview } from "@playnex/core";
import { claudeConfig, claudeOnce, NAMING } from "./ai-claude";
import type { createClient } from "./supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

/**
 * Revisión visual de la IA: mira la tira de 6 fotos del golpe (preparación → impacto → terminación)
 * y puntúa, de forma EXIGENTE, lo que el esqueleto no ve: empuñadura, tronco y peso, giro de hombros,
 * preparación de la pala, cadena cinética y terminación. null si la IA no está activada o no responde.
 */
export async function visualReview(
  supabase: DB,
  opts: { keyframesPath: string; strokeName: string; guide: Pick<StrokeGuide, "objective" | "steps"> | null; coachText: string | null },
): Promise<VisualReview | null> {
  if (!claudeConfig()) return null;
  const { data: blob } = await supabase.storage.from("vision-frames").download(opts.keyframesPath);
  if (!blob || blob.size > 3_500_000) return null;
  const b64 = Buffer.from(await blob.arrayBuffer()).toString("base64");
  const steps = opts.guide?.steps.map((s, i) => `${i + 1}. ${s.title}${s.detail ? `: ${s.detail}` : ""}`).join("\n") ?? "";

  const system = [
    "Eres un entrenador de pádel de élite y evaluador técnico muy EXIGENTE. Revisas un golpe a partir de 6 fotos de un vídeo, numeradas 1-6 y en orden: 1-2 preparación y desplazamiento, 3 justo antes del impacto, 4 impacto, 5-6 terminación y recuperación.",
    "Puntúa de 0 a 10 cada aspecto. Escala estricta: 9-10 solo si es de nivel profesional, casi perfecto; 7-8 bueno con detalles; 5-6 aceptable con fallos claros; 0-4 fallos importantes. Ante la duda, puntúa más bajo. Si un aspecto no se ve bien en las fotos, pon score null (no lo inventes).",
    "Aspectos (códigos):",
    "- ai_grip: empuñadura. En voleas, bandeja, víbora, remates y saque debe ser continental (o ligeramente este de derecha); en golpes de fondo, continental o este. Mírala en las fotos donde se vea la mano.",
    "- ai_trunk: peso del cuerpo e inclinación del tronco al empezar y al golpear (orientado hacia delante, hacia la bola, no echado atrás).",
    "- ai_shoulders: giro de hombros en la preparación y su apertura al golpear.",
    "- ai_racket_prep: preparación de la pala (compacta y a tiempo según el golpe; en la volea, corta y por delante, sin llevarla muy atrás).",
    "- ai_kinetic_chain: cadena cinética en el impacto (piernas → cadera → tronco → hombro → brazo → pala, en orden), golpeo por delante del cuerpo.",
    "- ai_finish: terminación y vuelta a la posición (en la volea, volver a la posición de volea con la pala delante; equilibrio).",
    "Comprueba también si en las fotos se ve realmente un golpe (stroke_visible) y si coincide con el golpe indicado (matches_stroke; null si no se puede saber). Si no coincide, di qué golpe parece (looks_like).",
    "overall: nota visual global del golpe, igual de exigente.",
    NAMING,
    'Responde SOLO con un JSON así: {"stroke_visible": true, "matches_stroke": true, "looks_like": "", "items": {"ai_grip": {"score": 0, "note": "frase corta"}, "ai_trunk": {...}, "ai_shoulders": {...}, "ai_racket_prep": {...}, "ai_kinetic_chain": {...}, "ai_finish": {...}}, "overall": 0, "summary": "2 frases"}',
  ].join("\n");

  const text = await claudeOnce({
    system,
    maxTokens: 900,
    content: [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } },
      {
        type: "text",
        text:
          `Golpe indicado: ${opts.strokeName}.\n` +
          (opts.guide?.objective ? `Objetivo del golpe: ${opts.guide.objective}\n` : "") +
          (steps ? `Pasos del golpe (${opts.coachText ? "metodología del entrenador" : "nuestra metodología"}):\n${steps}\n` : "") +
          (opts.coachText ? `Metodología del entrenador:\n${opts.coachText.slice(0, 3000)}\n` : "") +
          "Revisa el golpe en las 6 fotos y responde con el JSON.",
      },
    ],
  });
  return text ? parseVisualReview(text) : null;
}

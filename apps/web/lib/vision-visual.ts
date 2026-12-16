import "server-only";

import { parseVisualReview, type Metric, type StrokeGuide, type VisualReview } from "@playnex/core";
import { claudeConfig, claudeOnce, NAMING } from "./ai-claude";
import type { createClient } from "./supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

/** Modelo para revisar el vídeo: el más potente (se puede cambiar con AI_VISION_MODEL). */
export const VISION_MODEL = process.env.AI_VISION_MODEL || "claude-opus-5-5";
/** Hojas del golpe a cámara lenta que se suben junto a la vista general. */
const SLOW_SHEETS = 3;

/**
 * Las hojas del vídeo (vista general + cámara lenta) de un análisis, en base64, para enseñárselas
 * a la IA. Vacío si el análisis es antiguo y no las tiene.
 */
export async function videoSheets(supabase: DB, keyframesPath: string | null): Promise<string[]> {
  if (!keyframesPath || !/-keys\.jpg$/.test(keyframesPath)) return [];
  const paths = [keyframesPath, ...Array.from({ length: SLOW_SHEETS }, (_, i) => keyframesPath.replace(/-keys\.jpg$/, `-slow-${i + 1}.jpg`))];
  const out: string[] = [];
  for (const p of paths) {
    const { data: blob } = await supabase.storage.from("vision-frames").download(p);
    if (blob && blob.size <= 3_500_000) out.push(Buffer.from(await blob.arrayBuffer()).toString("base64"));
  }
  return out;
}

/**
 * Revisión visual de la IA: «ve» el vídeo como secuencia de fotogramas — el vídeo completo (12
 * fotogramas) y el golpe a cámara lenta (36 fotogramas cada 1/18 s, de 1,1 s antes del impacto a
 * 0,85 s después) — y puntúa, de forma EXIGENTE, lo que el esqueleto no ve: empuñadura, tronco y peso, giro de hombros,
 * preparación de la pala, cadena cinética y terminación. null si la IA no está activada o no responde.
 */
export async function visualReview(
  supabase: DB,
  opts: {
    keyframesPath: string;
    strokeName: string;
    guide: Pick<StrokeGuide, "objective" | "steps"> | null;
    coachText: string | null;
    /** Datos del esqueleto que PuntoLab tiene que revisar uno a uno viendo el vídeo. */
    metrics?: Metric[];
  },
): Promise<VisualReview | null> {
  if (!claudeConfig()) return null;
  const images = await videoSheets(supabase, opts.keyframesPath);
  if (!images.length) return null;
  const hasSlow = images.length > 1;
  // Nombre y explicación de cada dato, en español, para que la IA sepa qué comprobar
  const names = ((await import("../messages/es.json")).default as { Vision: { metrics: Record<string, { name: string; explain: string }> } }).Vision.metrics;
  const toCheck = (opts.metrics ?? [])
    .map((m) => `- ${m.code} · ${names[m.code]?.name ?? m.code}: ${m.value} ${m.unit} (${m.kind === "measured" ? "medido" : "estimado"})${names[m.code]?.explain ? ` — ${names[m.code]!.explain.slice(0, 160)}` : ""}`)
    .join("\n");
  const steps = opts.guide?.steps.map((s, i) => `${i + 1}. ${s.title}${s.detail ? `: ${s.detail}` : ""}`).join("\n") ?? "";

  const system = [
    "Eres un entrenador de pádel de élite y evaluador técnico muy EXIGENTE. Revisas el VÍDEO de un golpe, que recibes como secuencia de fotogramas en hojas (cada hoja: 12 fotogramas en orden, de izquierda a derecha y de arriba abajo, con su tiempo).",
    "Hoja 1: el vídeo completo (vista general, tiempo en segundos desde el inicio; el fotograma más cercano al impacto va marcado en verde). Hojas 2-4: el golpe a CÁMARA LENTA, un fotograma cada 1/18 s, con el tiempo respecto al impacto (negativo = antes; «IMPACTO» en verde).",
    "LO PRIMERO: mira en los fotogramas con qué mano sujeta la pala el jugador (puede ser diestro o zurdo) y analiza TODO según esa mano (derecha/revés, lado del golpe). No supongas nada: manda lo que se ve en cada fotograma.",
    "Analiza el golpe COMPLETO como si vieras el vídeo a cámara lenta, fotograma a fotograma: desplazamiento y pasos, preparación (pala, hombros, peso), el impacto y la cadena cinética, y la terminación y recuperación. Fíjate en cómo cambia el cuerpo de un fotograma al siguiente.",
    "Puntúa de 0 a 10 cada aspecto. Escala estricta: 9-10 solo si es de nivel profesional, casi perfecto; 7-8 bueno con detalles; 5-6 aceptable con fallos claros; 0-4 fallos importantes. Ante la duda, puntúa más bajo. Si un aspecto no se ve bien en los fotogramas, pon score null (no lo inventes).",
    "Aspectos (códigos):",
    "- ai_grip: empuñadura. En voleas, bandeja, víbora, remates y saque debe ser continental (o ligeramente este de derecha); en golpes de fondo, continental o este. Mírala en los fotogramas donde se vea mejor la mano.",
    "- ai_trunk: peso del cuerpo e inclinación del tronco al empezar y al golpear (orientado hacia delante, hacia la bola, no echado atrás).",
    "- ai_shoulders: giro de hombros en la preparación y su apertura al golpear.",
    "- ai_racket_prep: preparación de la pala (compacta y a tiempo según el golpe; en la volea, corta y por delante, sin llevarla muy atrás).",
    "- ai_kinetic_chain: cadena cinética en el impacto (piernas → cadera → tronco → hombro → brazo → pala, en orden), golpeo por delante del cuerpo.",
    "- ai_finish: terminación y vuelta a la posición (en la volea, volver a la posición de volea con la pala delante; equilibrio).",
    "Comprueba también si en el vídeo se ve realmente un golpe (stroke_visible) y si coincide con el golpe indicado (matches_stroke; null si no se puede saber). Si no coincide, di qué golpe parece (looks_like).",
    "Además, puntúa los 4 apartados de la evaluación general (areas), igual de exigente:",
    "- tecnica: técnica del golpe (empuñadura, preparación de la pala, plano y punto de impacto).",
    "- mecanica: mecánica del golpe (apoyos en el impacto, peso hacia el golpe, giro y cadena cinética).",
    "- antes: antes del golpe (espera, split-step, pasos y desplazamiento a la bola, colocación y carga de piernas).",
    "- despues: después del golpe (terminación, equilibrio y vuelta a la posición).",
    "overall: nota visual global del golpe, igual de exigente.",
    "En cada note di lo que ves nombrando el MOMENTO del golpe, no con tiempos: «en la espera», «al acercarte a la bola», «en el armado», «justo antes del impacto», «en el impacto», «en la terminación», «en la recuperación» (p. ej. «en el armado la pala se va detrás de la cabeza»). Un tiempo solo como detalle si ayuda. summary: 2-3 frases con lo más importante.",
    'Incluye también en el JSON "hand": "right" o "left" (la mano de la pala que ves).',
    "REVISA TAMBIÉN CADA DATO DEL ESQUELETO que se te da (checks): compáralo con lo que ves en el vídeo. verdict «ok» si el vídeo lo confirma, «wrong» si el vídeo muestra otra cosa (p. ej. dice rodillas muy flexionadas y se ven casi rectas), «unclear» si no se ve bien. note: muy corta (máx. 12 palabras), nombrando el momento del golpe. Sé estricto: no confirmes lo que no se ve.",
    NAMING,
    'Responde SOLO con un JSON así: {"stroke_visible": true, "matches_stroke": true, "looks_like": "", "hand": "right", "items": {"ai_grip": {"score": 0, "note": "frase corta"}, "ai_trunk": {...}, "ai_shoulders": {...}, "ai_racket_prep": {...}, "ai_kinetic_chain": {...}, "ai_finish": {...}}, "areas": {"tecnica": {"score": 0, "note": "frase corta"}, "mecanica": {...}, "antes": {...}, "despues": {...}}, "checks": {"codigo_del_dato": {"verdict": "ok", "note": "frase muy corta"}}, "overall": 0, "summary": "2-3 frases"}',
  ].join("\n");

  const text = await claudeOnce({
    system,
    model: VISION_MODEL,
    maxTokens: 6000,
    content: [
      ...images.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
      {
        type: "text",
        text:
          `Golpe indicado: ${opts.strokeName}.\n` +
          (opts.guide?.objective ? `Objetivo del golpe: ${opts.guide.objective}\n` : "") +
          (steps ? `Pasos del golpe (${opts.coachText ? "metodología del entrenador" : "nuestra metodología"}):\n${steps}\n` : "") +
          (opts.coachText ? `Metodología del entrenador:\n${opts.coachText.slice(0, 3000)}\n` : "") +
          (toCheck ? `Datos del esqueleto a revisar (uno a uno en checks):\n${toCheck}\n` : "") +
          (hasSlow
            ? "Revisa el golpe completo (vista general + cámara lenta) y responde con el JSON."
            : "Solo tienes la vista general del vídeo. Revisa el golpe y responde con el JSON."),
      },
    ],
  });
  return text ? parseVisualReview(text) : null;
}

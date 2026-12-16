import "server-only";

import { parseGnoReview, parseVisualReview, type GnoReview, type Metric, type StrokeGuide, type VisualReview } from "@playnex/core";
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

/** Perfil GNOHUB del golpe (manual biomecánico + guía de grabación) de la base de conocimiento. */
export type StrokeProfile = {
  title: string;
  objective: string;
  preparation: string;
  kinetic_chain: string;
  impact: string;
  finish: string;
  physical: string;
  errors: string;
  indicators: string;
  perspective: string;
  optimal_view: string;
  analysis_priority: string;
  mechanics?: string;
};

export async function strokeProfile(supabase: DB, stroke: string): Promise<StrokeProfile | null> {
  const { data } = await supabase
    .from("vision_stroke_profiles")
    .select("title, objective, preparation, kinetic_chain, impact, finish, physical, errors, indicators, perspective, optimal_view, analysis_priority, mechanics")
    .contains("strokes", [stroke])
    .maybeSingle();
  return (data as StrokeProfile | null) ?? null;
}

/** Revisión guardada (kind «visual»): la parte de técnica vista / datos y la parte GNOHUB. */
export function parseStoredReview(content: string | null | undefined): { visual: VisualReview | null; gno: GnoReview | null } {
  if (!content) return { visual: null, gno: null };
  let gno: GnoReview | null = null;
  try {
    const j = JSON.parse(content) as { gno?: unknown };
    if (j.gno) gno = parseGnoReview(JSON.stringify(j.gno));
  } catch {
    /* texto antiguo */
  }
  return { visual: parseVisualReview(content), gno };
}

/** Reglas de las referencias principales (Volúmenes 01 y 02) que la IA tiene que cumplir. */
const GNOHUB_RULES = [
  "REFERENCIAS PRINCIPALES: GNOHUB Volumen 01 «Manual de biomecánica aplicada al pádel» (objetivo táctico, preparación, cadena cinética, impacto, terminación, capacidades, errores e indicadores de cada golpe) y Volumen 02 «Guía de captura y análisis corporal» (perspectiva óptima, segmentación temporal y límites de una cámara).",
  "Interpreta el golpe según su OBJETIVO TÁCTICO (perfil del golpe). En potencia la coordinación suele ser proximal-distal (suelo, piernas, pelvis, tronco, hombro, brazo, antebrazo, pala); en bloqueo y dejada prima regular la energía. No existe una única técnica válida.",
  "1. Identifica la VARIANTE del golpe y la LATERALIDAD (mano de la pala que se ve: diestro/zurdo).",
  "2. Verifica la CAPTURA: ángulo real de la cámara frente a la perspectiva óptima del golpe, calidad (encuadre, pies y pala visibles, desenfoque, ocultaciones). Con 30 fotogramas por segundo el impacto puede quedar entre fotogramas: es ESTIMADO, no confirmado.",
  "3. Divide el gesto en FASES: preparation (orientación y apoyos), load (flexión y descenso de pelvis), backswing (armado: codo y pala), acceleration (orden temporal de los movimientos), impact (impacto estimado: extensión, altura y posición relativa), finish (desaceleración, equilibrio, recuperación).",
  "4. Analiza cada SEGMENTO (feet, ankles, knees, hips_pelvis, trunk, shoulder, elbow, forearm_wrist, racket) y la COORDINACIÓN temporal entre ellos. La secuencia de movimientos no demuestra transferencia de energía.",
  "5. Separa: ERROR OBSERVADO (lo que se ve), POSIBLES CAUSAS biomecánicas (no diagnósticos clínicos) e HIPÓTESIS (a confirmar). Cada observación lleva confianza 0-1.",
  "6. NO inventes ángulos, velocidades, fuerzas ni medidas: los únicos números válidos son las mediciones calculadas que se te dan. NO uses rangos biomecánicos como referencia universal.",
  "7. NO afirmes que se ha cumplido el objetivo táctico si no se ve la trayectoria de la pelota (ball_visible=false → criterio tactical con score null).",
  "8. NO evalúes articulaciones ocultas ni lo que esta perspectiva no deja ver: status not_evaluable y añádelo a not_evaluable. De lado se ve bien flexión, avance y altura; de frente, simetría y apoyos; desde atrás, alineación y desplazamientos; la rotación interna del hombro, la pronación y la cara de la pala en 3D son poco fiables con una cámara.",
  "En cada error indica en «at» el instante del fotograma donde mejor se ve (segundos respecto al impacto, como en las etiquetas de la cámara lenta; negativo = antes). Un error importante necesita varias evidencias compatibles; si solo hay una, baja la confianza. Una pequeña desviación con un gesto coordinado y funcional es una posible variante técnica válida, no un error.",
  "9. PRIORIZA los errores por su influencia potencial en la eficacia del golpe (influence high/medium/low) y da para cada uno una corrección técnica y un ejercicio concreto (series/repeticiones o tiempo).",
  "10. Criterios (0-10, exigente: 9-10 solo nivel profesional; ante la duda, más bajo; null si no se puede valorar): preparation, placement (colocación y apoyos), coordination, impact (estimado), finish, tactical. Con su confianza.",
].join("\n");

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
    /** Datos del esqueleto que GNOHUB tiene que revisar uno a uno viendo el vídeo. */
    metrics?: Metric[];
    /** Perfil GNOHUB del golpe (manual + guía de grabación). */
    profile?: StrokeProfile | null;
    /** Ángulo de cámara deducido por el esqueleto. */
    view?: string | null;
  },
): Promise<(VisualReview & { gno: GnoReview | null }) | null> {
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
    "- ai_racket_prep: preparación de la pala, valorada según ESTE golpe (perfil): amplitud del armado en relación con el tiempo disponible, la coordinación de la cadena cinética y la eficacia del golpe. Bloqueo: muy reducida. Volea cortada de ataque: moderada o AMPLIA, NO penalices un armado largo si hay buena coordinación, anticipación y control del impacto; su pala combina avance y descenso (más vertical no es mejor).",
    "- ai_kinetic_chain: cadena cinética en el impacto (piernas → cadera → tronco → hombro → brazo → pala, en orden), golpeo por delante del cuerpo.",
    "- ai_finish: terminación y vuelta a la posición (en la volea, volver a la posición de volea con la pala delante; equilibrio).",
    "Comprueba también si en el vídeo se ve realmente un golpe (stroke_visible) y si coincide con el golpe indicado (matches_stroke; null si no se puede saber). Si no coincide, di qué golpe parece (looks_like).",
    "overall: nota visual global del golpe, igual de exigente.",
    GNOHUB_RULES,
    "En cada note di lo que ves nombrando el MOMENTO del golpe, no con tiempos: «en la espera», «al acercarte a la bola», «en el armado», «justo antes del impacto», «en el impacto», «en la terminación», «en la recuperación» (p. ej. «en el armado la pala se va detrás de la cabeza»). Un tiempo solo como detalle si ayuda. summary: 2-3 frases con lo más importante.",
    'Incluye también en el JSON "hand": "right" o "left" (la mano de la pala que ves).',
    "REVISA TAMBIÉN CADA DATO DEL ESQUELETO que se te da (checks): compáralo con lo que ves en el vídeo. verdict «ok» si el vídeo lo confirma, «wrong» si el vídeo muestra otra cosa (p. ej. dice rodillas muy flexionadas y se ven casi rectas), «unclear» si no se ve bien. note: muy corta (máx. 12 palabras), nombrando el momento del golpe. Sé estricto: no confirmes lo que no se ve.",
    NAMING,
    'Responde SOLO con un JSON así: {"stroke_visible": true, "matches_stroke": true, "looks_like": "", "hand": "right", "items": {"ai_grip": {"score": 0, "note": "frase corta"}, "ai_trunk": {...}, "ai_shoulders": {...}, "ai_racket_prep": {...}, "ai_kinetic_chain": {...}, "ai_finish": {...}}, "areas": {"tecnica": {"score": 0, "note": "frase corta"}, "mecanica": {...}, "antes": {...}, "despues": {...}}, "checks": {"codigo_del_dato": {"verdict": "ok", "note": "frase muy corta"}}, "overall": 0, "summary": "2-3 frases", "gno": {"stroke": "codigo_variante", "laterality": "right|left", "capture": {"view": "side|front|back|oblique_front|oblique_back", "optimal": true, "quality": "good|limited|invalid", "issues": ["..."]}, "ball_visible": false, "phases": {"preparation": {"status": "ok|improve|error|not_evaluable", "note": "...", "confidence": 0.0}, "load": {...}, "backswing": {...}, "acceleration": {...}, "impact": {...}, "finish": {...}}, "segments": {"feet": {"status": "...", "note": "...", "confidence": 0.0}, "ankles": {...}, "knees": {...}, "hips_pelvis": {...}, "trunk": {...}, "shoulder": {...}, "elbow": {...}, "forearm_wrist": {...}, "racket": {...}}, "coordination": {"note": "...", "confidence": 0.0}, "criteria": {"preparation": {"score": 0, "confidence": 0.0, "note": "..."}, "placement": {...}, "coordination": {...}, "impact": {...}, "finish": {...}, "tactical": {"score": null, "confidence": 0, "note": "no se ve la pelota"}}, "errors": [{"phase": "backswing", "segment": "racket", "at": -0.4, "observed": "lo que se ve", "causes": ["posible causa"], "hypothesis": "hipótesis", "confidence": 0.0, "influence": "high|medium|low", "correction": "corrección técnica", "exercise": "ejercicio concreto"}], "strengths": [{"note": "...", "confidence": 0.0}], "not_evaluable": ["..."], "summary": "2-3 frases"}}',
  ].join("\n");

  const text = await claudeOnce({
    system,
    model: VISION_MODEL,
    maxTokens: 9000,
    content: [
      ...images.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
      {
        type: "text",
        text:
          `Golpe indicado: ${opts.strokeName}.\n` +
          (opts.profile
            ? `PERFIL DEL GOLPE (Volumen 01 y 02) — ${opts.profile.title}:\nObjetivo táctico: ${opts.profile.objective}\nPreparación: ${opts.profile.preparation}\nCadena cinética: ${opts.profile.kinetic_chain}\nImpacto: ${opts.profile.impact}\nTerminación: ${opts.profile.finish}\nCapacidades físicas: ${opts.profile.physical}\nErrores posibles: ${opts.profile.errors}\nIndicadores de resultado (solo con pelota): ${opts.profile.indicators}\nPerspectiva óptima: ${opts.profile.perspective} · Prioridad de análisis: ${opts.profile.analysis_priority}\n${opts.profile.mechanics ? `Mecánica y criterios: ${opts.profile.mechanics}\n` : ""}`
            : "") +
          (opts.view ? `Ángulo de cámara deducido por el esqueleto: ${opts.view === "side" ? "de lado" : opts.view === "front" ? "de frente" : "desde atrás"}.\n` : "") +
          (opts.guide?.objective ? `Objetivo del golpe (nuestra guía): ${opts.guide.objective}\n` : "") +
          (steps ? `Pasos del golpe (${opts.coachText ? "metodología del entrenador" : "nuestra metodología"}):\n${steps}\n` : "") +
          (opts.coachText ? `Metodología del entrenador:\n${opts.coachText.slice(0, 3000)}\n` : "") +
          (toCheck ? `Mediciones calculadas del esqueleto (los ÚNICOS números válidos; revísalas una a una en checks):\n${toCheck}\n` : "") +
          (hasSlow
            ? "Revisa el golpe completo (vista general + cámara lenta) y responde con el JSON."
            : "Solo tienes la vista general del vídeo. Revisa el golpe y responde con el JSON."),
      },
    ],
  });
  if (!text) return null;
  const visual = parseVisualReview(text);
  if (!visual) return null;
  let gno: GnoReview | null = null;
  const m = /\{[\s\S]*\}/.exec(text);
  try {
    const j = m ? (JSON.parse(m[0]) as { gno?: unknown }) : {};
    if (j.gno) gno = parseGnoReview(JSON.stringify(j.gno));
  } catch {
    gno = null;
  }
  return { ...visual, gno };
}

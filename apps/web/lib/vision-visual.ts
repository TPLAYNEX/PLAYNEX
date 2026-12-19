import "server-only";

import {
  countChars,
  parseGnoReview,
  sha256Hex,
  type InstructionsMeta,
  parseVisualReview,
  searchKnowledge,
  DEFAULT_SCORE_BANDS,
  type BiomechConfig,
  type QualityBand,
  type GnoReview,
  type Metric,
  type StoredOpenAiReview,
  type StrokeGuide,
  type VisualReview,
} from "@playnex/core";
import { NAMING, type AiContent } from "./ai-openai";
import { knowledgeDocs } from "./vision";
import type { createClient } from "./supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

/** Hojas del golpe a cámara lenta que se suben junto a la vista general. */
const SLOW_SHEETS = 3;

/** Rutas de las hojas del vídeo (vista general + cámara lenta). */
export function sheetPaths(keyframesPath: string | null): string[] {
  if (!keyframesPath || !/-keys\.jpg$/.test(keyframesPath)) return [];
  return [keyframesPath, ...Array.from({ length: SLOW_SHEETS }, (_, i) => keyframesPath.replace(/-keys\.jpg$/, `-slow-${i + 1}.jpg`))];
}

/**
 * Las hojas del vídeo de un análisis, en base64 y con su ruta, para enseñárselas a la IA.
 * Vacío si el análisis es antiguo y no las tiene.
 */
export async function videoSheets(supabase: DB, keyframesPath: string | null): Promise<{ data: string; path: string }[]> {
  const results = await Promise.all(sheetPaths(keyframesPath).map(async (path) => {
    const { data: blob } = await supabase.storage.from("vision-frames").download(path);
    if (!blob || blob.size > 3_500_000) return null;
    return { data: Buffer.from(await blob.arrayBuffer()).toString("base64"), path };
  }));
  return results.filter((item): item is { data: string; path: string } => item !== null);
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

/** Revisión guardada (kind «visual»): técnica vista / datos, la parte GNOHUB y (OpenAI) los puntos. */
export function parseStoredReview(content: string | null | undefined): {
  visual: VisualReview | null;
  gno: GnoReview | null;
  points: Pick<StoredOpenAiReview, "points" | "total" | "overall_confidence"> | null;
} {
  if (!content) return { visual: null, gno: null, points: null };
  let gno: GnoReview | null = null;
  let points: Pick<StoredOpenAiReview, "points" | "total" | "overall_confidence"> | null = null;
  try {
    const j = JSON.parse(content) as { gno?: unknown; source?: string; points?: StoredOpenAiReview["points"]; total?: StoredOpenAiReview["total"]; overall_confidence?: number };
    if (j.gno) gno = parseGnoReview(JSON.stringify(j.gno));
    if (j.source === "openai" && j.points && j.total) points = { points: j.points, total: j.total, overall_confidence: Number(j.overall_confidence ?? 0) };
  } catch {
    /* texto antiguo */
  }
  return { visual: parseVisualReview(content), gno, points };
}

/** Memoria del golpe que se recupera de Supabase en cada análisis (también se ve en el Debug Lab). */
export type VisionMemory = {
  profile: StrokeProfile | null;
  /** Regla de medición del motor para este golpe (rangos, armado esperado, secuencia) y reglas de su familia. */
  engine: { version: string; spec: unknown; rules: { code: string; label: string; correction: string }[] } | null;
  knowledge: { title: string; body: string }[];
  ownerInstructions: string;
  visionInstructions: string;
  /** Versión, caracteres y huella guardados de cada instrucción (para comprobar la integridad). */
  ownerMeta: Partial<InstructionsMeta> | null;
  visionMeta: Partial<InstructionsMeta> | null;
  /** PROMPT MAESTRO de la V2 (con el principio de neutralidad); null si no existe. */
  visionInstructionsV2: string | null;
  visionMetaV2: Partial<InstructionsMeta> | null;
  corrections: { item_label: string | null; verdict: string; modified_text: string | null; comment: string | null }[];
};

export async function visionMemory(supabase: DB, stroke: string, strokeName: string, objective: string | null): Promise<VisionMemory> {
  const [profile, cfgRow, docs, mem] = await Promise.all([
    strokeProfile(supabase, stroke),
    supabase.from("vision_biomech_configs").select("version, config").eq("status", "active").maybeSingle(),
    knowledgeDocs(supabase).catch(() => []),
    supabase.rpc("vision_ai_memory", { p_stroke: stroke }),
  ]);
  const cfg = (cfgRow.data?.config ?? null) as BiomechConfig | null;
  const spec = cfg?.strokes?.[stroke] ?? null;
  const rules = (cfg?.rules ?? []).filter((r) => !r.families || (spec && r.families.includes(spec.family))).map((r) => ({ code: r.code, label: r.label, correction: r.correction }));
  const query = [strokeName, stroke.replace(/_/g, " "), objective ?? ""].join(" ");
  // Solo conocimientos de ESTE golpe: fuera los que hablan de otro golpe (p. ej. la volea plana
  // cuando se evalúa una volea cortada) y las guías de otros golpes
  const guideNames = docs.filter((d) => d.kind === "stroke" && d.id !== stroke).map((d) => d.title.toLowerCase());
  const own = strokeName.toLowerCase();
  const knowledge = searchKnowledge(query, docs, 8)
    .filter((h) => h.score > 0)
    .filter((h) => !(h.kind === "stroke" && h.id !== stroke))
    .filter((h) => {
      const tl = h.title.toLowerCase();
      if (tl.includes(own) || own.includes(tl)) return true;
      const otherVariant = guideNames.some((g) => g !== own && tl.includes(g));
      const otherVolley = /volea/.test(stroke) && /volea (plana|bloqueo)|chancletazo|bloqueo/.test(tl) && !new RegExp(stroke.split("_")[1] ?? "~").test(tl);
      return !otherVariant && !otherVolley;
    })
    .slice(0, 4)
    .map((h) => ({ title: h.title, body: (docs.find((d) => d.id === h.id && d.kind === h.kind)?.text ?? h.snippet).slice(0, 2500) }));
  const m = (mem.data ?? {}) as {
    instructions?: string;
    vision_instructions?: string;
    instructions_meta?: Partial<InstructionsMeta> | null;
    vision_instructions_meta?: Partial<InstructionsMeta> | null;
    vision_instructions_v2?: string | null;
    vision_instructions_v2_meta?: Partial<InstructionsMeta> | null;
    corrections?: VisionMemory["corrections"];
  };
  return {
    profile,
    engine: cfg ? { version: String(cfgRow.data?.version ?? cfg.version ?? ""), spec, rules } : null,
    knowledge,
    // COMPLETAS: sin recortes (el límite de 60.000 caracteres se controla al guardar)
    ownerInstructions: String(m.instructions ?? ""),
    visionInstructions: String(m.vision_instructions ?? ""),
    ownerMeta: m.instructions_meta ?? null,
    visionMeta: m.vision_instructions_meta ?? null,
    visionInstructionsV2: typeof m.vision_instructions_v2 === "string" ? m.vision_instructions_v2 : null,
    visionMetaV2: m.vision_instructions_v2_meta ?? null,
    corrections: (m.corrections ?? []).slice(0, 20),
  };
}

/** Reglas de las referencias GNOHUB que la IA tiene que cumplir al evaluar. */
const RULES = [
  "Eres el evaluador técnico de GNOHUB: entrenador de pádel de élite y biomecánico, con la MÁXIMA EXIGENCIA. La referencia es un jugador profesional de primer nivel ejecutando ESTE golpe.",
  "Recibes el VÍDEO de un golpe como fotogramas ORIGINALES del vídeo (sin repetir), en hojas de hasta 12 (en orden, de izquierda a derecha y de arriba abajo; la segunda hoja continúa a la primera). Cada fotograma lleva su tiempo respecto al impacto (negativo = antes; «IMPACTO» en verde). Alrededor del impacto van todos los fotogramas seguidos; en la preparación y en la terminación, más espaciados. Cubren el golpe completo, desde la preparación hasta la recuperación.",
  "REFERENCIAS: GNOHUB Volumen 01 «Manual de biomecánica aplicada al pádel», Volumen 02 «Guía de captura y análisis corporal» y Documento 03 (motor de medición). Se te da lo que corresponde a este golpe, su variante, su objetivo y la perspectiva: el perfil del golpe, la regla del motor, los conocimientos, las instrucciones del propietario y las correcciones de los entrenadores. Las correcciones e instrucciones del propietario MANDAN sobre tu criterio.",
  "1. Comprueba si el golpe que se ve es el indicado (stroke_check; evidencias concretas). Mira la mano de la pala en los fotogramas (laterality_seen) y el ángulo real de la cámara (perspective_seen: 0 frente, 90 lateral, 180 espalda, 45/135 oblicuos). Valora la captura.",
  "2. Divide el gesto en FASES (preparation, load, backswing, acceleration, impact, finish) y analiza cada SEGMENTO (feet, ankles, knees, hips_pelvis, trunk, shoulder, elbow, forearm_wrist, racket) y la coordinación. La secuencia de movimientos no demuestra transferencia de energía.",
  "3. PUNTÚA 6 APARTADOS con su máximo: preparation_reading (Preparación y lectura) 0-10; positioning_distance (Posicionamiento y distancia) 0-15; kinetic_chain (Cadena cinética) 0-25; impact_quality (Calidad del impacto) 0-25; racket_path (Trayectoria de la pala) 0-15; finish_recovery (Terminación y recuperación) 0-10. Puedes usar decimales. NO calcules la suma: la hace el servidor.",
  "Escala: el máximo solo para una ejecución de nivel profesional, sin defectos visibles. 85-100 % del máximo: nivel profesional con detalles mínimos; 70-85 %: bueno con defectos claros; 50-70 %: fallos que afectan a la eficacia; menos del 50 %: fallos importantes. Ante la duda, puntúa más bajo.",
  "Cada apartado lleva: justification (por qué esa puntuación frente a la referencia profesional), evidence (1 a 3 observaciones con el instante «t» del fotograma, en segundos respecto al impacto como en su etiqueta) y confidence 0-1. Si un apartado no se puede ver en estos fotogramas o desde esta perspectiva, points null, explica por qué y confianza baja.",
  "4. Errores: separa ERROR OBSERVADO (lo que se ve), POSIBLES CAUSAS biomecánicas (no diagnósticos clínicos), HIPÓTESIS y CONSECUENCIA técnica probable. Un error importante necesita varias evidencias compatibles; si solo hay una, baja la confianza. Ordénalos por influencia en la eficacia del golpe y da para cada uno una corrección técnica y un ejercicio concreto (series/repeticiones o tiempo). Una pequeña desviación en un gesto coordinado y funcional puede ser una variante técnica válida, no un error.",
  "5. NO inventes ángulos, velocidades, fuerzas ni medidas: los únicos números válidos son las MEDICIONES CORPORALES calculadas que se te dan (revísalas una a una en checks: ok si el vídeo lo confirma, wrong si muestra otra cosa, unclear si no se ve). NO inventes efectos de la pelota ni resultados tácticos: si no se ve la pelota (ball_visible=false), no afirmes dónde fue ni si cumplió su objetivo.",
  "6. NO evalúes articulaciones ocultas ni lo que esta perspectiva no deja ver (status not_evaluable y añádelo a not_evaluable). De lado se ve bien flexión, avance y altura; de frente, simetría y apoyos; desde atrás, alineación y desplazamientos; la rotación interna del hombro, la pronación y la cara de la pala en 3D son poco fiables con una cámara. Con 30 fotogramas por segundo el impacto es ESTIMADO.",
  "7. Notas cortas y claras en español, nombrando el MOMENTO del golpe («en el armado», «justo antes del impacto»…). summary: 2-3 frases con lo más importante. Los códigos y enumeraciones, en inglés como en el esquema.",
  "8. FORMATO CONCISO (no cambia lo que evalúas, solo cómo lo escribes): notas de fases y segmentos de hasta 20 palabras; cada justificación de hasta 40 palabras; cada evidencia de hasta 15 palabras; en checks, una nota de hasta 10 palabras (vacía si el dato es correcto); sin repetir la misma observación en varios campos.",
  NAMING,
].join("\n");

/**
 * Reglas de la evaluación v2 (trazable). Mismos apartados, pesos y suma del servidor; cambia cómo se
 * justifica y se registra cada descuento. El PROMPT MAESTRO (instrucciones permanentes) va completo
 * a continuación y MANDA sobre estas reglas en metodología; estas solo fijan el formato trazable.
 */
/** Principio prioritario de puntuación (texto del propietario, 17-12-2026). Prevalece en la V2. */
export const SCORING_PRINCIPLE = [
  "PRINCIPIO PRIORITARIO DE PUNTUACIÓN (prevalece sobre cualquier otra instrucción):",
  "No aumentes ni disminuyas artificialmente las puntuaciones. Evalúa cada ejecución con independencia, objetividad y proporcionalidad, utilizando exclusivamente criterios técnicos y evidencias suficientes.",
  "La máxima exigencia debe aplicarse al rigor del análisis, no a la reducción de las puntuaciones.",
  "Toda la escala de 0 a 100 debe estar disponible. Si una ejecución merece 100 puntos, puede obtenerlos. Si merece 30 puntos, debe recibirlos.",
  "No es obligatorio encontrar errores en cada golpe.",
  "Una recomendación de optimización no implica necesariamente una deficiencia técnica.",
  "La incertidumbre o falta de visibilidad debe afectar a la confianza del análisis y no reducir artificialmente la puntuación.",
].join("\n");

const RULES_V2 = (bands: QualityBand[]) =>
  [
    SCORING_PRINCIPLE,
    "Eres el evaluador técnico de GNOHUB: entrenador de pádel de élite y biomecánico. La referencia es la EXCELENCIA TÉCNICA PROFESIONAL en ESTE golpe y el criterio es el mismo para todos: evalúa la ejecución observada, nunca la identidad ni el nivel declarado de la persona.",
    "Recibes el VÍDEO como fotogramas ORIGINALES (sin repetir), en hojas de hasta 12 (en orden, de izquierda a derecha y de arriba abajo; la segunda hoja continúa a la primera). Cada uno lleva su tiempo respecto al impacto (negativo = antes; «IMPACTO» en verde). Alrededor del impacto van seguidos; en la preparación y en la terminación, más espaciados.",
    "REFERENCIAS: Volúmenes 01 y 02 y Documento 03 de GNOHUB, a través del perfil del golpe, la regla del motor, los conocimientos, las instrucciones permanentes y las correcciones aprobadas de entrenadores (estas MANDAN sobre tu criterio).",
    "1. Comprueba el golpe indicado (stroke_check), la mano de la pala (laterality_seen), el ángulo real de la cámara (perspective_seen) y la captura.",
    "2. FASES (preparation, load, backswing, acceleration, impact, finish) y SEGMENTOS (feet, ankles, knees, hips_pelvis, trunk, shoulder, elbow, forearm_wrist, racket). La secuencia de movimientos no demuestra por sí sola la transferencia de energía.",
    "3. PUNTÚA 6 APARTADOS con su máximo: preparation_reading 0-10 (espera, anticipación observable, preparación, armado, orientación, adaptación temporal); positioning_distance 0-15 (ajuste de pies, distancia a la pelota, base, estabilidad, espacio para golpear); kinetic_chain 0-25 (tren inferior, apoyos, transferencia, cadera-tronco, hombro, brazo, continuidad, secuencia de aceleración); impact_quality 0-25 (altura funcional, distancia, posición relativa, sincronización, estabilidad, estructura del brazo, control de muñeca, orientación observable de la pala); racket_path 0-15 (dirección de aceleración, componentes horizontal, vertical y transversal, continuidad, adecuación al objetivo táctico); finish_recovery 0-10 (acompañamiento, desaceleración, equilibrio, recuperación de apoyos, preparación del siguiente golpe). Decimales permitidos. NO calcules la suma: la hace el servidor.",
    `ESCALA ORIENTATIVA sobre 100 (provisional): ${bands.map((b) => `${b.min}+ ${b.label}`).join("; ")}. Las notas altas necesitan EVIDENCIAS POSITIVAS de calidad técnica (positives); la ausencia de un error visible no garantiza una ejecución excelente. No confundas estética con eficiencia, amplitud con calidad, velocidad con coordinación, una posición aislada con la ejecución completa ni un movimiento reconocible con un movimiento correcto.`,
    "NEUTRALIDAD (prioritario): la exigencia está en el rigor del análisis, no en bajar notas. No tiendas a puntuar alto ni bajo; no intentes contentar al jugador, demostrar exigencia ni acercarte a una nota esperada; no favorezcas ni perjudiques a ningún nivel. Toda la escala de 0 a 100 está disponible: una ejecución excelente puede obtener el máximo si cumple íntegramente los criterios evaluables con evidencia suficiente. No descuentes puntos solo porque siempre haya margen de mejora, ni des una ejecución por perfecta solo porque no veas errores.",
    "EFICIENCIA REAL: no hay un modelo rígido idéntico para todos. Acepta soluciones biomecánicas distintas si son funcionalmente eficientes (coordinación, adaptación, estabilidad, continuidad y adecuación al objetivo). No son incorrectos por sí solos: armados amplios, terminaciones bajas, movimientos rápidos de la pala, apoyos abiertos, transferencias dinámicas, apoyos posteriores al impacto, inclinaciones corporales funcionales ni adaptaciones individuales. Analiza siempre el contexto completo.",
    "PROPORCIONALIDAD: un error menor tiene una repercusión menor y uno grave, importante; una diferencia estética sin consecuencia funcional no descuenta; nada de descuentos acumulados por una misma causa ni descuentos fijos universales. Puede no haber errores relevantes demostrables: dilo (errors vacío) sin inventarlos.",
    "4. ERRORES con identificador único (E1, E2…). Cada uno: name, kind (confirmed = error técnico confirmado; possible = posible error; improvable = aspecto mejorable; optimization = optimización de alto rendimiento, no es un error; hypothesis = hipótesis biomecánica; adaptation = adaptación funcional; perspective_limit = limitación de observación; not_evaluable), basis (measured = dato del sistema de medición; observed = visible en los fotogramas; inferred = interpretación razonable), fase y segmento, observed (lo demostrado), frames (etiquetas de los fotogramas), at, cause (causa observada o hipótesis), consequence (consecuencia funcional), severity (critical, important, moderate, minor, aesthetic = diferencia estética sin repercusión funcional), confidence, primary (apartado principal), deducted (puntos que resta en ese apartado), secondary (otros apartados SOLO si hay una consecuencia funcional independiente y demostrable, cada uno con su justificación), justification, correction y exercise.",
    "UNA deficiencia resta en UN apartado. No la vuelvas a descontar en otros apartados salvo consecuencia independiente justificada en secondary. Una hipótesis (solo puede generar una recomendación de comprobación), una optimización de alto rendimiento, una adaptación funcional, una limitación de observación, algo no evaluable o una diferencia estética (severity aesthetic) NO restan puntos (deducted 0 o null). Cada descuento debe explicar: criterio evaluado, característica de la ejecución, diferencia funcional con la excelencia, momento, repercusión e importancia.",
    "La FALTA DE VISIBILIDAD baja la confianza o deja el apartado no evaluable (points null); NUNCA baja la calidad técnica. No toda diferencia con el máximo es una penalización: puntos no obtenidos por falta de evidencias positivas no son errores.",
    "5. Por APARTADO: observed (qué se ha observado), positives (lo ejecutado correctamente, evidencias positivas), deficiencies (ids de los errores que restan aquí), limitations (limitaciones de observación), evidence (1-3 con su instante y su base), missing_for_higher (qué diferencia técnica observable falta para una puntuación superior, con su momento), justification y confidence. Prohibido lo genérico («puede mejorar respecto a la referencia profesional»): nombra la diferencia observable, su momento y su repercusión.",
    "6. NO inventes ángulos, velocidades, fuerzas, actividad muscular, efectos ni resultados tácticos: los únicos números válidos son las MEDICIONES CORPORALES dadas (revísalas en checks). Una estimación visual no es una medición exacta. Si no se ve la pelota, no afirmes dónde fue.",
    "7. card (lo que ve el jugador, en español sencillo, cada frase completa de hasta 20 palabras): objective (objetivo táctico del golpe en una frase), strengths (hasta 3, solo si hay evidencia), improvements (hasta 3, cada una ligada a su error confirmado o posible), coach_tip (una consigna técnica breve y fácil de recordar). No inventes fortalezas ni errores para rellenar.",
    "8. FORMATO CONCISO: notas de fases y segmentos de hasta 20 palabras; justificaciones de hasta 40; evidencias de hasta 15; checks con nota de hasta 10 (vacía si es correcto); sin repetir la misma observación en varios campos. summary: 2-3 frases. Códigos y enumeraciones en inglés como en el esquema.",
    NAMING,
  ].join("\n");

/**
 * GNOHUB V2 Essential (solo laboratorio): va DESPUÉS de las reglas V2 y del PROMPT MAESTRO, que no
 * cambian. Solo reduce la EXTENSIÓN de la respuesta; el análisis se hace completo.
 */
export const ESSENTIAL_FORMAT = [
  "FORMATO ESENCIAL (GNOHUB V2 Essential). Sustituye solo al punto 8 (FORMATO): cambia la EXTENSIÓN de la respuesta, NO el análisis. Haz íntegramente y con el mismo rigor todos los pasos y criterios anteriores (identificación del golpe, análisis temporal por fases, cadena cinética por segmentos, 6 apartados con sus máximos, errores trazables, una deficiencia resta en un solo apartado, separación entre error, hipótesis e incertidumbre, neutralidad y proporcionalidad). Escribir menos no es analizar menos ni puntuar distinto.",
  "- phases y segments: status y confidence siempre; note vacía si status es ok; si no, hasta 12 palabras.",
  "- errors: todos los campos de trazabilidad (kind, basis, fase, segmento, observed, frames, at, severity, confidence, primary, deducted, secondary con su justificación obligatoria si resta). why reúne causa, repercusión funcional y por qué resta o no (hasta 30 palabras). correction hasta 15 palabras. Sin ejercicio: se dará en el chat si el jugador lo pide.",
  "- points: por apartado points, confidence, positives (hasta 3, de hasta 10 palabras), deficiencies (ids), evidence (1-2, de hasta 12 palabras, con su instante y su base), missing_for_higher (hasta 15 palabras; vacío si tiene el máximo) y justification (hasta 25 palabras).",
  "- limitations: las limitaciones de observación relevantes, una sola vez (hasta 4, de hasta 12 palabras). checks: SOLO las mediciones dudosas o incorrectas (wrong o unclear), con nota de hasta 10 palabras; las correctas no se escriben.",
  "- card como siempre (frases de hasta 20 palabras); summary: 1-2 frases. Las explicaciones extensas se generarán después en el chat a partir de esta evaluación, los fotogramas y las mediciones.",
].join("\n");

/** Reglas propias de la volea cortada de ataque (derecha y revés). */
const VOLEA_CORTADA_RULES = [
  "REGLAS ESPECÍFICAS · VOLEA CORTADA DE ATAQUE (derecha o revés):",
  "- Objetivo táctico habitual: que la pelota bote cerca de la línea de saque contraria y llegue al cristal de fondo con poco rebote, para dificultar la defensa y el globo del rival.",
  "- El armado puede ser AMPLIO si hay tiempo para organizar la ejecución: no penalices automáticamente un armado largo.",
  "- Un descenso pronunciado de la pala no es automáticamente un error; en pelotas altas se admite una trayectoria descendente más pronunciada. No penalices la caída de la pala solo por su posición final ni confundas una trayectoria descendente rápida con pérdida de control.",
  "- Considera juntos: altura del impacto, perspectiva, velocidad observable de entrada, tiempo disponible, intención ofensiva, estabilidad, transferencia corporal, trayectoria completa, orientación de la pala y acompañamiento hacia el objetivo.",
  "- No afirmes que falta acompañamiento horizontal si la perspectiva no permite evaluarlo con fiabilidad. Una terminación baja puede ser completamente funcional.",
  "- No afirmes efecto, bote cerca de la línea ni poco rebote en el cristal si no aparece en la grabación.",
].join("\n");

const profileText = (p: StrokeProfile) =>
  [
    `PERFIL DEL GOLPE (Volúmenes 01 y 02) — ${p.title}`,
    `Objetivo táctico: ${p.objective}`,
    `Preparación: ${p.preparation}`,
    `Cadena cinética: ${p.kinetic_chain}`,
    `Impacto: ${p.impact}`,
    `Terminación: ${p.finish}`,
    `Capacidades físicas: ${p.physical}`,
    `Errores posibles: ${p.errors}`,
    `Indicadores de resultado (solo con pelota): ${p.indicators}`,
    `Perspectiva óptima: ${p.perspective} · Prioridad de análisis: ${p.analysis_priority}`,
    ...(p.mechanics ? [`Mecánica y criterios: ${p.mechanics}`] : []),
  ].join("\n");

/** Petición completa de la evaluación (lista para enviar a OpenAI en segundo plano). */
export type VisionRequest = {
  /** Reglas + instructions del propietario + PROMPT MAESTRO (1.er punto de caché). */
  system: string;
  /** Contexto fijo del golpe (2.º punto de caché). */
  stroke: string;
  /** Fotogramas y datos de este análisis. */
  content: AiContent;
  frames: number;
  debug: Record<string, unknown>;
  memoryMs: number;
};

/**
 * Prepara la evaluación del golpe: los fotogramas (las hojas del vídeo), las mediciones corporales
 * (solo valores: sin nota ni clasificación del motor) y la memoria biomecánica del golpe. Las
 * instrucciones (reglas + instrucciones permanentes COMPLETAS) van primero y no cambian entre
 * análisis, para que OpenAI las tenga en caché; lo propio de cada golpe va en el mensaje.
 * null si no hay hojas del vídeo.
 */
export async function buildVisionRequest(
  supabase: DB,
  opts: {
    keyframesPath: string;
    stroke: string;
    strokeName: string;
    guide: Pick<StrokeGuide, "objective" | "steps"> | null;
    coachText: string | null;
    metrics?: Metric[];
    perspectiveDeg?: number | null;
    laterality?: "right" | "left" | null;
    view?: string | null;
    /** v1 (producción) o v2 (trazable, en pruebas administrativas). */
    version?: "v1" | "v2";
    playerCalibration?: boolean;
    bands?: QualityBand[];
    /** Laboratorio: V2 completa (por defecto) o V2 Essential (misma evaluación, respuesta más breve). */
    variant?: "full" | "essential";
    /** Laboratorio: otra versión del PROMPT MAESTRO (del historial). */
    promptOverride?: { text: string; meta: Partial<InstructionsMeta> | null; label: string } | null;
  },
): Promise<VisionRequest | null> {
  const version = opts.version ?? "v1";
  const t0 = Date.now();
  const [sheets, memory] = await Promise.all([videoSheets(supabase, opts.keyframesPath), visionMemory(supabase, opts.stroke, opts.strokeName, opts.guide?.objective ?? null)]);
  const memoryMs = Date.now() - t0;
  if (!sheets.length) return null;

  const names = ((await import("../messages/es.json")).default as { Vision: { metrics: Record<string, { name: string; explain: string }> } }).Vision.metrics;
  const measurements = (opts.metrics ?? []).map((m) => ({ code: m.code, name: names[m.code]?.name ?? m.code, value: m.value, unit: m.unit, kind: m.kind, confidence: m.confidence }));
  const measureText = measurements.map((m) => `- ${m.code} · ${m.name}: ${m.value} ${m.unit} (${m.kind === "measured" ? "medido" : "estimado"}, confianza ${Math.round((m.confidence ?? 0) * 100)} %)`).join("\n");
  const steps = opts.guide?.steps.map((s, i) => `${i + 1}. ${s.title}${s.detail ? `: ${s.detail}` : ""}`).join("\n") ?? "";
  const persp = opts.perspectiveDeg ?? null;

  // PROMPT MAESTRO: la V1 usa el de siempre; la V2, su versión neutral (si existe); el laboratorio puede elegir otra
  const prompt = opts.promptOverride
    ? { text: opts.promptOverride.text, meta: opts.promptOverride.meta, label: opts.promptOverride.label }
    : version === "v2" && memory.visionInstructionsV2 !== null
      ? { text: memory.visionInstructionsV2, meta: memory.visionMetaV2, label: "v2" }
      : { text: memory.visionInstructions, meta: memory.visionMeta, label: "v1" };
  const system = [
    version === "v2" ? RULES_V2(opts.bands ?? DEFAULT_SCORE_BANDS) : RULES,
    ...(memory.ownerInstructions ? [`INSTRUCCIONES PERMANENTES DEL PROPIETARIO:\n${memory.ownerInstructions}`] : []),
    ...(prompt.text ? [`INSTRUCCIONES PERMANENTES PARA EVALUAR GOLPES:\n${prompt.text}`] : []),
    ...(opts.playerCalibration ? [
      "Responde de forma compacta. Conserva todas las comprobaciones y errores relevantes. Notas de fase y segmento de hasta 5 palabras, justificación de hasta 14, evidencia de hasta 8. Usa una sola evidencia si basta para el nivel asignado. Evita repetir el resumen.",
      ...(opts.stroke === "volea_cortada_derecha" ? [
        "En preparation_reading compara espera y fin del armado antes del avance. Cita el instante de cada rasgo visible: (1) postura demasiado erguida, con poca flexión de cadera y rodillas que dificulta el ajuste; (2) cabeza de pala preparada demasiado baja respecto al contacto previsto, obligando a elevarla tarde en vez de iniciar el corte desde arriba. Ver la pala encima de la bola en espera no demuestra altura suficiente al final del armado. Antes de elogiarla, contrasta su cabeza con el contacto previsto justo antes del avance y comprueba si necesita remontar. No deduzcas su altura de la muñeca.",
        "Si ambos defectos están confirmados y limitan la ejecución, preparación como máximo 5/10. Con uno confirmado ajusta según su repercusión. Registra el descuento solo en preparación, sin duplicar la misma causa. Corrige según proceda: flexiona cadera y rodillas antes del ajuste y prepara antes la cabeza de la pala por encima del contacto previsto. No penalices una adaptación funcional por altura o falta de tiempo ni lo que no se vea.",
        "Objetivo de la volea cortada de ataque de derecha: que la bola muera antes del cristal de fondo o llegue con poco rebote para impedir un globo cómodo. En la justificación de trayectoria distingue la compatibilidad técnica con ese objetivo del resultado observado. Si falta el vuelo, bote o rebote, indica qué no se ve sin premiarlo ni castigarlo. No deduzcas el resultado de la mano del jugador. Valora cada apartado desde el nivel demostrado. 50%: ejecución irregular con pérdida funcional. 60%: funcional con compensaciones. 70%: eficaz con margen técnico claro. 80%: control avanzado demostrado durante la transición, sin compensación funcional relevante en ese apartado. 90-100%: precisión y eficiencia profesionales sostenidas. No partas del máximo.",
        "Compara la transición, no dos poses aisladas. Una volea que sale adelante con compensaciones visibles corresponde al 60-70% en el apartado afectado. Para superarlo explica qué ventaja funcional se mantiene o mejora entre ambos instantes. No basta repetir una postura cambiando el tiempo. En cadena cinética busca transferencia de peso compatible con los apoyos, coordinación tronco-brazo y equilibrio al salir. Distingue ajuste táctico de pérdida de control. Contrasta espera y armado, ajuste y espacio, apoyos y coordinación del tronco, estructura antes y durante el contacto, recorrido de la pala y recuperación. Para superar el 70% en un apartado aporta dos observaciones distintas en instantes distintos que demuestren esa calidad y explicita el acierto. Si no es evaluable usa null. No inventes instantes ni penalices dos veces.",
      ] : []),
    ] : []),
    ...(version === "v2" && opts.variant === "essential" ? [ESSENTIAL_FORMAT] : []),
  ].join("\n\n");
  const integrity = async (text: string, meta: Partial<InstructionsMeta> | null) => {
    const sent = system.includes(text) ? text : "";
    const sha = await sha256Hex(sent);
    return {
      version: meta?.version ?? null,
      chars_saved: meta?.chars ?? countChars(text),
      chars_sent: countChars(sent),
      sha256_saved: meta?.sha256 ?? null,
      sha256_sent: sha,
      intact: meta?.sha256 ? sha === meta.sha256 && countChars(sent) === meta.chars : sent === text,
      text: sent,
    };
  };

  // CONTEXTO FIJO DEL GOLPE (2.º punto de caché): igual para todos los análisis de este golpe
  const ownSteps = Boolean(opts.coachText); // con metodología de un entrenador, los pasos son del jugador
  const stroke = [
    memory.profile ? profileText(memory.profile) : "Perfil del golpe: no hay perfil importado para este golpe.",
    ...(version === "v2" && /^volea_cortada/.test(opts.stroke) ? [VOLEA_CORTADA_RULES] : []),
    ...(memory.engine?.spec ? [`REGLA DEL MOTOR (Documento 03, versión ${memory.engine.version}) para este golpe — rangos de referencia, armado esperado y secuencia:\n${JSON.stringify(memory.engine.spec).slice(0, 5000)}`] : []),
    ...(memory.engine?.rules.length ? [`Reglas biomecánicas de su familia:\n${memory.engine.rules.map((r) => `- ${r.label}: ${r.correction}`).join("\n")}`] : []),
    ...(opts.guide?.objective ? [`Objetivo del golpe (nuestra guía): ${opts.guide.objective}`] : []),
    ...(steps && !ownSteps ? [`Pasos del golpe (nuestra metodología):\n${steps}`] : []),
    ...(memory.knowledge.length ? [`Conocimientos relacionados:\n${memory.knowledge.map((k) => `## ${k.title}\n${k.body}`).join("\n\n")}`] : []),
    ...(memory.corrections.length
      ? [`CORRECCIONES DE ENTRENADORES en análisis anteriores de este golpe (aplícalas):\n${memory.corrections.map((c) => `- ${c.item_label ?? ""} → ${c.verdict === "reject" ? "rechazado" : "modificado"}${c.modified_text ? `: ${c.modified_text}` : ""}${c.comment ? ` (${c.comment})` : ""}`).join("\n")}`]
      : []),
  ].join("\n\n");
  // DATOS DE ESTE ANÁLISIS (cambian siempre: van después de los fotogramas y no se guardan en caché)
  const text = [
    `Golpe indicado por el jugador: ${opts.strokeName} (${opts.stroke}). Compruébalo en stroke_check.`,
    `Lateralidad indicada por el jugador: ${opts.laterality === "left" ? "zurdo" : opts.laterality === "right" ? "diestro" : "sin indicar"}. Perspectiva elegida: ${persp !== null ? `${persp}°` : opts.view ?? "sin indicar"}. Compruébalas en laterality_seen y perspective_seen.`,
    ...(steps && ownSteps ? [`Pasos del golpe (metodología del entrenador):\n${steps}`] : []),
    ...(opts.coachText ? [`Metodología del entrenador:\n${opts.coachText.slice(0, 3000)}`] : []),
    measureText ? `MEDICIONES CORPORALES calculadas del esqueleto (los ÚNICOS números válidos):\n${measureText}` : "No hay mediciones corporales válidas para este vídeo.",
    "Evalúa el golpe completo y responde con el JSON del esquema.",
  ].join("\n\n");

  return {
    system,
    stroke,
    content: [...sheets.map((s) => ({ type: "image" as const, data: s.data, path: s.path })), { type: "text" as const, text }],
    frames: sheets.length,
    memoryMs,
    debug: {
      instructions: system,
      stroke_context: stroke,
      text,
      cache: { breakpoints: ["instructions", "stroke_context"], variable: "images + text" },
      images: sheets.map((s) => s.path),
      measurements,
      vision_instructions: { ...(await integrity(prompt.text, prompt.meta)), prompt: prompt.label },
      owner_instructions: await integrity(memory.ownerInstructions, memory.ownerMeta),
      version,
      variant: version === "v2" && opts.variant === "essential" ? "essential" : "full",
      context: { system_chars: countChars(system), stroke_chars: countChars(stroke), text_chars: countChars(text), est_tokens: Math.round((system.length + stroke.length + text.length) / 3.5) + sheets.length * 1500 },
      memory: {
        profile: memory.profile?.title ?? null,
        engine: memory.engine ? { version: memory.engine.version, spec: Boolean(memory.engine.spec), rules: memory.engine.rules.map((r) => r.code) } : null,
        knowledge: memory.knowledge.map((k) => k.title),
        owner_instructions: Boolean(memory.ownerInstructions),
        vision_instructions: Boolean(memory.visionInstructions),
        corrections: memory.corrections.length,
      },
    },
  };
}

/** Reglas internas que pueden condicionar la nota, con su procedencia (para el detector de sesgos). */
export function internalRules(): { source: "rules_v1" | "rules_v2" | "rules_volley" | "rules_essential"; text: string }[] {
  return [
    { source: "rules_v1", text: RULES },
    { source: "rules_v2", text: RULES_V2(DEFAULT_SCORE_BANDS) },
    { source: "rules_volley", text: VOLEA_CORTADA_RULES },
    { source: "rules_essential", text: ESSENTIAL_FORMAT },
  ];
}

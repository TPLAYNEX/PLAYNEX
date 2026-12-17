import "server-only";

import {
  countChars,
  EVAL_SCHEMA,
  parseGnoReview,
  sha256Hex,
  type InstructionsMeta,
  parseVisualReview,
  searchKnowledge,
  toStoredReview,
  type BiomechConfig,
  type GnoReview,
  type Metric,
  type OpenAiEval,
  type StoredOpenAiReview,
  type StrokeGuide,
  type VisualReview,
} from "@playnex/core";
import { aiConfig, aiOnce, NAMING } from "./ai-openai";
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
  const out: { data: string; path: string }[] = [];
  for (const p of sheetPaths(keyframesPath)) {
    const { data: blob } = await supabase.storage.from("vision-frames").download(p);
    if (blob && blob.size <= 3_500_000) out.push({ data: Buffer.from(await blob.arrayBuffer()).toString("base64"), path: p });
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
  const knowledge = searchKnowledge(query, docs, 4)
    .filter((h) => h.score > 0)
    .map((h) => ({ title: h.title, body: (docs.find((d) => d.id === h.id && d.kind === h.kind)?.text ?? h.snippet).slice(0, 2500) }));
  const m = (mem.data ?? {}) as {
    instructions?: string;
    vision_instructions?: string;
    instructions_meta?: Partial<InstructionsMeta> | null;
    vision_instructions_meta?: Partial<InstructionsMeta> | null;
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
    corrections: (m.corrections ?? []).slice(0, 20),
  };
}

/** Reglas de las referencias GNOHUB que la IA tiene que cumplir al evaluar. */
const RULES = [
  "Eres el evaluador técnico de GNOHUB: entrenador de pádel de élite y biomecánico, con la MÁXIMA EXIGENCIA. La referencia es un jugador profesional de primer nivel ejecutando ESTE golpe.",
  "Recibes el VÍDEO de un golpe como fotogramas en hojas (cada hoja: 12 fotogramas en orden, de izquierda a derecha y de arriba abajo, con su tiempo). Hoja 1: vídeo completo (segundos desde el inicio; el fotograma más cercano al impacto en verde). Hojas 2-4: el golpe a CÁMARA LENTA, un fotograma cada 1/18 s, con el tiempo respecto al impacto (negativo = antes; «IMPACTO» en verde).",
  "REFERENCIAS: GNOHUB Volumen 01 «Manual de biomecánica aplicada al pádel», Volumen 02 «Guía de captura y análisis corporal» y Documento 03 (motor de medición). Se te da lo que corresponde a este golpe, su variante, su objetivo y la perspectiva: el perfil del golpe, la regla del motor, los conocimientos, las instrucciones del propietario y las correcciones de los entrenadores. Las correcciones e instrucciones del propietario MANDAN sobre tu criterio.",
  "1. Comprueba si el golpe que se ve es el indicado (stroke_check; evidencias concretas). Mira la mano de la pala en los fotogramas (laterality_seen) y el ángulo real de la cámara (perspective_seen: 0 frente, 90 lateral, 180 espalda, 45/135 oblicuos). Valora la captura.",
  "2. Divide el gesto en FASES (preparation, load, backswing, acceleration, impact, finish) y analiza cada SEGMENTO (feet, ankles, knees, hips_pelvis, trunk, shoulder, elbow, forearm_wrist, racket) y la coordinación. La secuencia de movimientos no demuestra transferencia de energía.",
  "3. PUNTÚA 6 APARTADOS con su máximo: preparation_reading (Preparación y lectura) 0-10; positioning_distance (Posicionamiento y distancia) 0-15; kinetic_chain (Cadena cinética) 0-25; impact_quality (Calidad del impacto) 0-25; racket_path (Trayectoria de la pala) 0-15; finish_recovery (Terminación y recuperación) 0-10. Puedes usar decimales. NO calcules la suma: la hace el servidor.",
  "Escala: el máximo solo para una ejecución de nivel profesional, sin defectos visibles. 85-100 % del máximo: nivel profesional con detalles mínimos; 70-85 %: bueno con defectos claros; 50-70 %: fallos que afectan a la eficacia; menos del 50 %: fallos importantes. Ante la duda, puntúa más bajo.",
  "Cada apartado lleva: justification (por qué esa puntuación frente a la referencia profesional), evidence (lista de observaciones con el instante «t» del fotograma, en segundos respecto al impacto como en la cámara lenta; null solo si es de la vista general) y confidence 0-1. Si un apartado no se puede ver en estos fotogramas o desde esta perspectiva, points null, explica por qué y confianza baja.",
  "4. Errores: separa ERROR OBSERVADO (lo que se ve), POSIBLES CAUSAS biomecánicas (no diagnósticos clínicos), HIPÓTESIS y CONSECUENCIA técnica probable. Un error importante necesita varias evidencias compatibles; si solo hay una, baja la confianza. Ordénalos por influencia en la eficacia del golpe y da para cada uno una corrección técnica y un ejercicio concreto (series/repeticiones o tiempo). Una pequeña desviación en un gesto coordinado y funcional puede ser una variante técnica válida, no un error.",
  "5. NO inventes ángulos, velocidades, fuerzas ni medidas: los únicos números válidos son las MEDICIONES CORPORALES calculadas que se te dan (revísalas una a una en checks: ok si el vídeo lo confirma, wrong si muestra otra cosa, unclear si no se ve). NO inventes efectos de la pelota ni resultados tácticos: si no se ve la pelota (ball_visible=false), no afirmes dónde fue ni si cumplió su objetivo.",
  "6. NO evalúes articulaciones ocultas ni lo que esta perspectiva no deja ver (status not_evaluable y añádelo a not_evaluable). De lado se ve bien flexión, avance y altura; de frente, simetría y apoyos; desde atrás, alineación y desplazamientos; la rotación interna del hombro, la pronación y la cara de la pala en 3D son poco fiables con una cámara. Con 30 fotogramas por segundo el impacto es ESTIMADO.",
  "7. Notas cortas y claras en español, nombrando el MOMENTO del golpe («en el armado», «justo antes del impacto»…). summary: 2-3 frases con lo más importante. Los códigos y enumeraciones, en inglés como en el esquema.",
  NAMING,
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

/**
 * Evaluación del golpe por OpenAI: ve los 48 fotogramas, las mediciones corporales (solo valores:
 * sin nota ni clasificación del motor) y la memoria biomecánica del golpe, y puntúa los 6 apartados
 * con justificación y evidencias. null si OpenAI no está configurado, no responde o se ha alcanzado
 * el presupuesto (no se inventa nada).
 */
export async function visualReview(
  supabase: DB,
  opts: {
    userId: string;
    analysisId: string;
    keyframesPath: string;
    stroke: string;
    strokeName: string;
    guide: Pick<StrokeGuide, "objective" | "steps"> | null;
    coachText: string | null;
    /** Mediciones corporales del esqueleto (solo valores). */
    metrics?: Metric[];
    /** Perspectiva y lateralidad que eligió el jugador. */
    perspectiveDeg?: number | null;
    laterality?: "right" | "left" | null;
    view?: string | null;
  },
): Promise<(StoredOpenAiReview & { model: string; cost: number }) | null> {
  if (!aiConfig()) return null;
  const sheets = await videoSheets(supabase, opts.keyframesPath);
  if (!sheets.length) return null;
  const memory = await visionMemory(supabase, opts.stroke, opts.strokeName, opts.guide?.objective ?? null);

  const names = ((await import("../messages/es.json")).default as { Vision: { metrics: Record<string, { name: string; explain: string }> } }).Vision.metrics;
  const measurements = (opts.metrics ?? []).map((m) => ({ code: m.code, name: names[m.code]?.name ?? m.code, value: m.value, unit: m.unit, kind: m.kind, confidence: m.confidence }));
  const measureText = measurements.map((m) => `- ${m.code} · ${m.name}: ${m.value} ${m.unit} (${m.kind === "measured" ? "medido" : "estimado"}, confianza ${Math.round((m.confidence ?? 0) * 100)} %)`).join("\n");
  const steps = opts.guide?.steps.map((s, i) => `${i + 1}. ${s.title}${s.detail ? `: ${s.detail}` : ""}`).join("\n") ?? "";
  const persp = opts.perspectiveDeg ?? null;

  const system = [
    RULES,
    ...(memory.ownerInstructions ? [`INSTRUCCIONES PERMANENTES DEL PROPIETARIO:\n${memory.ownerInstructions}`] : []),
    ...(memory.visionInstructions ? [`INSTRUCCIONES PERMANENTES PARA EVALUAR GOLPES:\n${memory.visionInstructions}`] : []),
  ].join("\n\n");
  // Integridad: lo que va DENTRO del mensaje a OpenAI frente a lo guardado (caracteres y huella)
  const integrity = async (text: string, meta: Partial<InstructionsMeta> | null) => {
    const sent = system.includes(text) ? text : "";
    const sha = await sha256Hex(sent);
    return {
      version: meta?.version ?? null,
      chars_saved: meta?.chars ?? countChars(text),
      chars_sent: countChars(sent),
      sha256_saved: meta?.sha256 ?? null,
      sha256_sent: sha,
      intact: Boolean(meta?.sha256) ? sha === meta!.sha256 && countChars(sent) === meta!.chars : sent === text,
      text: sent,
    };
  };
  const visionIntegrity = await integrity(memory.visionInstructions, memory.visionMeta);
  const ownerIntegrity = await integrity(memory.ownerInstructions, memory.ownerMeta);

  const text = [
    `Golpe indicado: ${opts.strokeName} (${opts.stroke}).`,
    `Lateralidad indicada por el jugador: ${opts.laterality === "left" ? "zurdo" : opts.laterality === "right" ? "diestro" : "sin indicar"}. Perspectiva elegida: ${persp !== null ? `${persp}°` : opts.view ?? "sin indicar"}.`,
    memory.profile ? profileText(memory.profile) : "Perfil del golpe: no hay perfil importado para este golpe.",
    ...(memory.engine?.spec ? [`REGLA DEL MOTOR (Documento 03, versión ${memory.engine.version}) para este golpe — rangos de referencia, armado esperado y secuencia:\n${JSON.stringify(memory.engine.spec).slice(0, 5000)}`] : []),
    ...(memory.engine?.rules.length ? [`Reglas biomecánicas de su familia:\n${memory.engine.rules.map((r) => `- ${r.label}: ${r.correction}`).join("\n")}`] : []),
    ...(opts.guide?.objective ? [`Objetivo del golpe (nuestra guía): ${opts.guide.objective}`] : []),
    ...(steps ? [`Pasos del golpe (${opts.coachText ? "metodología del entrenador" : "nuestra metodología"}):\n${steps}`] : []),
    ...(opts.coachText ? [`Metodología del entrenador:\n${opts.coachText.slice(0, 3000)}`] : []),
    ...(memory.knowledge.length ? [`Conocimientos relacionados:\n${memory.knowledge.map((k) => `## ${k.title}\n${k.body}`).join("\n\n")}`] : []),
    ...(memory.corrections.length
      ? [`CORRECCIONES DE ENTRENADORES en análisis anteriores de este golpe (aplícalas):\n${memory.corrections.map((c) => `- ${c.item_label ?? ""} → ${c.verdict === "reject" ? "rechazado" : "modificado"}${c.modified_text ? `: ${c.modified_text}` : ""}${c.comment ? ` (${c.comment})` : ""}`).join("\n")}`]
      : []),
    measureText ? `MEDICIONES CORPORALES calculadas del esqueleto (los ÚNICOS números válidos):\n${measureText}` : "No hay mediciones corporales válidas para este vídeo.",
    sheets.length > 1 ? "Evalúa el golpe completo (vista general + cámara lenta) y responde con el JSON del esquema." : "Solo tienes la vista general. Evalúa lo que se pueda ver y responde con el JSON del esquema.",
  ].join("\n\n");

  const res = await aiOnce({
    system,
    content: [...sheets.map((s) => ({ type: "image" as const, data: s.data, path: s.path })), { type: "text" as const, text }],
    maxTokens: 16000,
    effort: "high",
    schema: { name: "gnohub_stroke_evaluation", schema: EVAL_SCHEMA },
    log: {
      supabase,
      userId: opts.userId,
      task: "vision_review",
      analysisId: opts.analysisId,
      debug: {
        frames: sheets.length * 12,
        measurements,
        vision_instructions: visionIntegrity,
        owner_instructions: ownerIntegrity,
        context: { system_chars: countChars(system), text_chars: countChars(text), est_tokens: Math.round((system.length + text.length) / 3.5) + sheets.length * 1500 },
        memory: {
          profile: memory.profile?.title ?? null,
          engine: memory.engine ? { version: memory.engine.version, spec: Boolean(memory.engine.spec), rules: memory.engine.rules.map((r) => r.code) } : null,
          knowledge: memory.knowledge.map((k) => k.title),
          owner_instructions: Boolean(memory.ownerInstructions),
          vision_instructions: Boolean(memory.visionInstructions),
          corrections: memory.corrections.length,
        },
      },
    },
  });
  if (!res?.json) return null;
  const stored = toStoredReview(res.json as OpenAiEval);
  return { ...stored, model: res.model, cost: res.cost };
}

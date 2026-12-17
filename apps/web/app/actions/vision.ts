"use server";

import { decompressPose, evaluateBiomech, GNO_MIN_CONFIDENCE, measureStroke, parsePerspective, type Perspective, type AreaResult, type BiomechConfig, type BiomechResult, type Finding, type Measurement } from "@playnex/core";
import { addDays, applyMetricChecks, applyVisualAreas, buildPlan, evaluate, MIN_ANSWER_SCORE, pointsEvaluation, searchKnowledge, gnoEvaluation, todayIn, visualCap, visualMetrics, type Focus, type GnoReview, type VisualReview } from "@playnex/core";
import {
  exerciseSchema,
  fieldsWithErrors,
  knowledgeArticleSchema,
  methodologyConfigSchema as configSchema,
  playerMethodologySchema,
  coachStrokeGuideSchema,
  STROKES,
  strokeGuideSchema,
  visionProfileSchema,
} from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { formToObject, keepValues, type FormState } from "@/lib/forms";
import { activeMethodology, coachMethodology, exerciseLibrary, knowledgeDocs, playerContext, POSE_MODEL } from "@/lib/vision";
import { aiConfig } from "@/lib/ai-openai";
import { parseStoredReview, strokeProfile } from "@/lib/vision-visual";
import { aiAnswer, aiEnabled } from "@/lib/vision-ai";
import type { AiSource } from "@/lib/ai-types";

function refresh() {
  revalidatePath("/[locale]/vision", "layout");
  revalidatePath("/[locale]/admin/vision", "layout");
}

// Perfil ---------------------------------------------------------------------------------------

export async function saveVisionProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const goals = formData.getAll("goals").map(String).filter(Boolean);
  const parsed = visionProfileSchema.safeParse({ ...raw, goals });
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const v = parsed.data;
  const { error } = await supabase.from("vision_profiles").upsert({
    user_id: user.id,
    experience_years: v.experienceYears,
    goals: v.goals,
    sessions_per_week: v.sessionsPerWeek,
    session_minutes: v.sessionMinutes,
    updated_at: new Date().toISOString(),
  });
  if (error) return { error: "generic", values: keepValues(raw) };
  if (raw.dominantHand === "right" || raw.dominantHand === "left") {
    await supabase.from("profiles").update({ dominant_hand: raw.dominantHand }).eq("id", user.id);
  }
  refresh();
  return { success: "saved" };
}

// Análisis ---------------------------------------------------------------------------------------

export type AnalysisPayload = {
  video: {
    kind: "training" | "match";
    cameraView: "back" | "side" | "front" | "other";
    title: string;
    durationSeconds: number;
    width: number;
    height: number;
    consentOthers: boolean;
    consentTraining: boolean;
    storagePath: string | null;
    videoId: string;
    /** Golpe analizado y de dónde sale: elegido por el jugador, detectado o detectado y corregido. */
    stroke: string | null;
    strokeSource: "user" | "detected" | "corrected" | null;
    strokeConfidence: number | null;
    /** Lateralidad declarada (diestro/zurdo), perspectiva y lado de la cámara elegidos antes de grabar. */
    laterality?: "right" | "left" | null;
    perspectiveDeg?: 0 | 45 | 90 | 135 | 180 | null;
    cameraSide?: "left" | "right" | null;
    /** Comprobación del golpe elegido (evidencias medidas y de la revisión del vídeo). */
    strokeCheck?: Record<string, unknown> | null;
    /** Todas las tomas de un mismo golpe comparten grupo; la principal es la obligatoria. */
    takeGroup: string;
    primary: boolean;
    /** true = cuenta en la evaluación global; false = se queda en borrador. */
    inGlobal: boolean;
  };
  /** Esqueleto 3D (metros) en el momento del impacto: 33 puntos [x, y, z, visibilidad]. */
  pose3d: number[][] | null;
  /** Foto del momento del golpe (ya subida por el navegador a «vision-frames/<usuario>/<vídeo>.jpg»). */
  impactFramePath: string | null;
  /** Tira de 6 fotos del golpe para la revisión visual de la IA («vision-frames/<usuario>/<vídeo>-keys.jpg»). */
  keyframesPath?: string | null;
  /** Medidas de todas las tomas juntas (media): con ellas se hace la única evaluación del golpe. */
  evaluationMetrics:
    | { code: string; value: number | null; unit: string; kind: "measured" | "estimated" | "not_evaluable"; confidence: number; frames: number; note?: string }[]
    | null;
  /** Análisis segundo a segundo de todo el vídeo. */
  timeline: { s: number; visible: number; hits: number; knee: number | null }[] | null;
  /** Golpes encontrados en el vídeo. */
  hits: number | null;
  contactT: number | null;
  /** Brazo que golpea (lateralidad vista por el esqueleto). */
  contactArm?: "left" | "right" | null;
  framesAnalyzed: number;
  framesWithPlayer: number;
  quality: Record<string, unknown>;
  calibration: unknown;
  pose: unknown;
  metrics: { code: string; value: number | null; unit: string; kind: "measured" | "estimated" | "not_evaluable"; confidence: number; frames: number; note?: string }[];
  algorithmVersion: string;
};

/**
 * Guarda un análisis hecho en el móvil, lo evalúa con la metodología activa
 * y crea (o adapta) el plan de entrenamiento. Devuelve el id del análisis.
 */
export async function saveAnalysis(payload: AnalysisPayload): Promise<{ id?: string; error?: string; review?: boolean }> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const p = payload;
  if (!p?.video || !Array.isArray(p.metrics) || p.metrics.length > 60) return { error: "generic" };
  if (!p.video.consentOthers) return { error: "vision.consent_others" };
  if (p.video.storagePath && !p.video.storagePath.startsWith(`${user.id}/`)) return { error: "forbidden" };
  if (!/^[0-9a-f-]{36}$/.test(p.video.videoId) || !/^[0-9a-f-]{36}$/.test(p.video.takeGroup)) return { error: "generic" };
  const stroke = p.video.stroke && (STROKES as readonly string[]).includes(p.video.stroke) ? p.video.stroke : null;
  if (!stroke) return { error: "vision.stroke_required" };

  const methodology = await activeMethodology(supabase);
  if (!methodology) return { error: "vision.no_methodology" };
  const config = methodology.config;

  const { data: sport } = await supabase.from("sports").select("id").eq("code", "padel").single();
  const { error: vErr } = await supabase.from("vision_videos").insert({
    id: p.video.videoId,
    user_id: user.id,
    sport_id: sport!.id,
    kind: p.video.kind,
    camera_view: p.video.cameraView,
    title: p.video.title.slice(0, 120) || null,
    storage_path: p.video.storagePath,
    duration_seconds: Math.round(p.video.durationSeconds * 100) / 100,
    width: p.video.width,
    height: p.video.height,
    consent_others: p.video.consentOthers,
    consent_training: p.video.consentTraining && Boolean(p.video.storagePath),
    stroke,
    stroke_source: p.video.strokeSource,
    stroke_confidence: p.video.strokeConfidence === null ? null : Math.min(1, Math.max(0, p.video.strokeConfidence)),
    take_group: p.video.takeGroup,
    take_primary: p.video.primary,
    in_global: Boolean(p.video.inGlobal),
    laterality: p.video.laterality === "left" || p.video.laterality === "right" ? p.video.laterality : null,
    perspective_deg: [0, 45, 90, 135, 180].includes(Number(p.video.perspectiveDeg)) ? p.video.perspectiveDeg : null,
    camera_side: p.video.cameraSide === "left" || p.video.cameraSide === "right" ? p.video.cameraSide : null,
    stroke_check: p.video.strokeCheck ? JSON.parse(JSON.stringify(p.video.strokeCheck).slice(0, 4000)) : null,
  });
  if (vErr) {
    if (vErr.message.includes("vision_limit_reached")) return { error: "vision.limit_reached" };
    return { error: vErr.message.includes("account_suspended") ? "accountSuspended" : "generic" };
  }

  const { data: analysis, error: aErr } = await supabase
    .from("vision_analyses")
    .insert({
      video_id: p.video.videoId,
      user_id: user.id,
      model: POSE_MODEL.name,
      model_version: POSE_MODEL.version,
      algorithm_version: p.algorithmVersion.slice(0, 40),
      frames_analyzed: p.framesAnalyzed,
      frames_with_player: p.framesWithPlayer,
      quality: p.quality,
      calibration: p.calibration ?? null,
      pose: p.pose ?? null,
      pose3d:
        Array.isArray(p.pose3d) && p.pose3d.length === 33 && p.pose3d.every((q) => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite))
          ? p.pose3d.map((q) => q.map((n) => Math.round(n * 1000) / 1000))
          : null,
      timeline: Array.isArray(p.timeline) && p.timeline.length <= 400
        ? p.timeline.map((x) => ({ s: Number(x.s) || 0, visible: Number(x.visible) || 0, hits: Number(x.hits) || 0, knee: x.knee === null ? null : Number(x.knee) }))
        : null,
      hits: Number.isInteger(p.hits) && p.hits! >= 0 ? p.hits : null,
      impact_frame_path:
        p.impactFramePath && p.impactFramePath === `${user.id}/${p.video.videoId}.jpg` ? p.impactFramePath : null,
      contact_t: p.contactT !== null && Number.isFinite(p.contactT) && p.contactT >= 0 ? Math.round(p.contactT * 100) / 100 : null,
      keyframes_path: p.keyframesPath && p.keyframesPath === `${user.id}/${p.video.videoId}-keys.jpg` ? p.keyframesPath : null,
    })
    .select("id")
    .single();
  if (aErr || !analysis) return { error: "generic" };

  // La toma principal con vídeo para revisar: GNOHUB lo revisa aparte (puede tardar más de un
  // minuto y Cloudflare corta a los 100 s sin respuesta). El navegador llama luego a /api/ai/visual
  // y después a finishAnalysis, que termina la evaluación con esa revisión.
  if (p.video.primary && p.keyframesPath && p.keyframesPath === `${user.id}/${p.video.videoId}-keys.jpg` && aiConfig()) {
    return { id: analysis.id, review: true };
  }
  return completeAnalysis(supabase, user.id, p, analysis.id, stroke, methodology, null, null);
}

/**
 * Termina un análisis después de la revisión de GNOHUB (/api/ai/visual): guarda las medidas ya
 * revisadas, la evaluación y el plan. Solo para un análisis propio y sin evaluación todavía.
 */
export async function finishAnalysis(payload: AnalysisPayload, analysisId: string): Promise<{ id?: string; error?: string }> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const p = payload;
  if (!p?.video || !Array.isArray(p.metrics) || p.metrics.length > 60 || !/^[0-9a-f-]{36}$/.test(analysisId)) return { error: "generic" };
  const { data: analysis } = await supabase.from("vision_analyses").select("id, video_id, vision_videos(stroke)").eq("id", analysisId).eq("user_id", user.id).maybeSingle();
  if (!analysis || analysis.video_id !== p.video.videoId) return { error: "generic" };
  const { count } = await supabase.from("vision_metrics").select("id", { count: "exact", head: true }).eq("analysis_id", analysisId);
  if (count) return { id: analysisId }; // ya terminado
  const stroke = ((analysis.vision_videos as unknown as { stroke: string | null } | null)?.stroke ?? null) as string | null;
  if (!stroke) return { error: "vision.stroke_required" };
  const methodology = await activeMethodology(supabase);
  if (!methodology) return { error: "vision.no_methodology" };
  const { data: row } = await supabase.from("ai_analysis_reviews").select("content").eq("analysis_id", analysisId).eq("kind", "visual").maybeSingle();
  const { visual, gno, points } = parseStoredReview(row?.content);
  return completeAnalysis(supabase, user.id, p, analysisId, stroke, methodology, visual, gno, points);
}

/**
 * Ejecuta el motor de medición y el biomecánico sobre el esqueleto guardado con la configuración
 * activa, y guarda el resultado (vision_biomech_results). null si no hay configuración o datos.
 */
async function runBiomech(
  supabase: Awaited<ReturnType<typeof getUser>>["supabase"],
  userId: string,
  analysisId: string,
  p: AnalysisPayload,
  stroke: string,
  gno: GnoReview | null,
): Promise<{ result: BiomechResult; measurement: Measurement } | null> {
  const { data: cfgRow } = await supabase.from("vision_biomech_configs").select("id, config").eq("status", "active").maybeSingle();
  if (!cfgRow) return null;
  const cfg = cfgRow.config as BiomechConfig;
  if (!cfg?.strokes?.[stroke]) return null;
  const frames = decompressPose(p.pose as { t: number; p: number[] | null }[] | null);
  if (frames.length < 10 || p.contactT === null || !p.video.width || !p.video.height) return null;
  const index = frames.reduce((b, f, i) => (Math.abs(f.t - p.contactT!) < Math.abs(frames[b]!.t - p.contactT!) ? i : b), 0);
  const arm = p.contactArm === "left" ? "left" : "right";
  const measurement = measureStroke(frames, { index, t: frames[index]!.t, arm, peakSpeed: 0 }, p.video.width, p.video.height);
  const crit = (c: keyof GnoReview["criteria"]) => {
    const v = gno?.criteria[c];
    return v && v.score !== null && v.confidence >= GNO_MIN_CONFIDENCE ? v.score : null;
  };
  const prepParts = [crit("preparation"), crit("placement")].filter((x): x is number => x !== null);
  // Perspectiva elegida frente a la óptima de la guía de grabación de ESTE golpe
  const prof = await strokeProfile(supabase, stroke);
  const optimalDeg = prof ? parsePerspective(prof.perspective).deg : null;
  const perspectiveDeg = [0, 45, 90, 135, 180].includes(Number(p.video.perspectiveDeg)) ? (p.video.perspectiveDeg as Perspective) : null;
  const result = evaluateBiomech(measurement, stroke, cfg, {
    perspectiveDeg,
    optimalDeg,
    interpretation: { impact: crit("impact"), finish: crit("finish"), chain: crit("coordination"), prep: prepParts.length ? prepParts.reduce((a, b) => a + b, 0) / prepParts.length : null },
    perspective: !gno ? "unknown" : gno.capture.quality === "invalid" ? "poor" : gno.capture.optimal === true ? "optimal" : gno.capture.optimal === false ? "poor" : "acceptable",
    identification: !gno?.stroke ? 0.6 : gno.stroke === stroke ? 0.9 : 0.4,
  });
  await supabase.from("vision_biomech_results").insert({
    analysis_id: analysisId,
    user_id: userId,
    config_id: cfgRow.id,
    engine: result.engine,
    measurement,
    result,
    score: result.score,
    confidence: result.confidence,
    classification: result.classification,
  });
  // Muestra para entrenar el clasificador (solo con permiso): etiqueta del usuario + datos extraídos
  if (p.video.consentTraining && p.video.storagePath && p.video.primary && (p.video.laterality === "left" || p.video.laterality === "right")) {
    await supabase.from("vision_training_samples").insert({
      video_id: p.video.videoId,
      analysis_id: analysisId,
      user_id: userId,
      user_stroke: stroke,
      laterality: p.video.laterality,
      perspective_deg: perspectiveDeg,
      camera_side: p.video.cameraSide ?? null,
      stroke_check: p.video.strokeCheck ?? null,
      features: measurement,
      engine: result.engine,
    });
  }
  return { result, measurement };
}

async function completeAnalysis(
  supabase: Awaited<ReturnType<typeof getUser>>["supabase"],
  userId: string,
  p: AnalysisPayload,
  analysisId: string,
  stroke: string,
  methodology: NonNullable<Awaited<ReturnType<typeof activeMethodology>>>,
  visual: VisualReview | null,
  gno: GnoReview | null,
  points: ReturnType<typeof parseStoredReview>["points"] = null,
): Promise<{ id?: string; error?: string }> {
  const user = { id: userId };
  const analysis = { id: analysisId };
  const config = methodology.config;
  // Con la evaluación de OpenAI (puntos por apartado) ya no hay aspectos «ai_» sueltos que guardar
  const vm = visual && !points ? visualMetrics(visual) : [];
  if (vm.length) {
    await supabase.from("vision_metrics").insert(vm.map((m) => ({ analysis_id: analysis.id, user_id: user.id, code: m.code, value: m.value, unit: m.unit, kind: m.kind, confidence: m.confidence, frames: m.frames, note: m.note ?? null })));
  }

  const metrics = applyMetricChecks(p.metrics, visual).map((m) => ({
    analysis_id: analysis.id,
    user_id: user.id,
    code: m.code,
    value: m.kind === "not_evaluable" ? null : m.value,
    unit: m.unit,
    kind: m.kind,
    confidence: Math.min(1, Math.max(0, m.confidence)),
    frames: m.frames,
    note: m.note?.slice(0, 300) ?? null,
  }));
  await supabase.from("vision_metrics").insert(metrics);

  // Una sola evaluación por golpe: en la toma principal, con las medidas de todas las tomas juntas
  if (!p.video.primary) {
    refresh();
    return { id: analysis.id };
  }
  let source = applyMetricChecks(Array.isArray(p.evaluationMetrics) && p.evaluationMetrics.length ? p.evaluationMetrics.slice(0, 80) : p.metrics, visual);
  if (vm.length) source = [...source.filter((m) => !m.code.startsWith("ai_")), ...vm];

  // Técnica, Mecánica, Antes y Después: también los revisa la IA viendo el vídeo (70 % IA, 30 % datos)
  const ev = applyVisualAreas(
    evaluate(
      source.map((m) => ({ ...m, value: m.kind === "not_evaluable" ? null : m.value })),
      config,
    ),
    visual,
    config.areas,
  );
  if (visual) {
    ev.overall = visualCap(ev.overall, visual);
    if (!visual.strokeVisible) ev.issues.unshift({ indicator: "ai_visible", label: "En el momento elegido no se ve un golpe claro: elige el golpe correcto en el vídeo", score: 0, priority: 10 });
    else if (visual.matchesStroke === false)
      ev.issues.unshift({ indicator: "ai_match", label: `El vídeo no parece ${stroke.replace(/_/g, " ")}${visual.looksLike ? ` (parece ${visual.looksLike})` : ""}: revisa el golpe indicado`, score: 0, priority: 10 });
  }
  // MOTOR BIOMECÁNICO GNOHUB (determinista, en el servidor): mide el esqueleto guardado y lo evalúa
  // con la configuración activa (Documento 03). La revisión del vídeo (gno) solo aporta lo que el
  // esqueleto no mide (impacto, preparación, terminación), marcado como interpretación.
  const g = gno ? gnoEvaluation(gno) : null;
  const warnings = ev.issues.filter((i) => i.indicator === "ai_visible" || i.indicator === "ai_match");
  const bio = await runBiomech(supabase, user.id, analysis.id, p, stroke, gno);
  let stored: { overall: number | null; confidence: number; areas: AreaResult[]; strengths: Finding[]; issues: Finding[] };
  if (points && gno) {
    // EVALUACIÓN OPENAI: la nota es la SUMA DEL SERVIDOR de los 6 apartados (100 puntos). El motor
    // biomecánico sigue midiendo (se guarda para el Debug Lab) pero no decide la nota.
    const pe = pointsEvaluation({ points: points.points, total: points.total, overall_confidence: points.overall_confidence, gno: { errors: [], strengths: gno.strengths.map((x) => ({ note: x.note, at: null, confidence: x.confidence })) } });
    stored = {
      overall: pe.overall,
      confidence: pe.confidence,
      areas: pe.areas,
      strengths: pe.strengths,
      issues: [
        ...warnings,
        ...(g?.issues ?? []),
        ...(pe.overall === null ? [{ indicator: "pts_no_score", label: "Sin nota global: en este vídeo no se pueden evaluar suficientes apartados. Repite el vídeo desde la perspectiva recomendada y con el cuerpo entero visible.", score: 0, priority: 9 }] : []),
      ],
    };
  } else if (bio) {
    const r = bio.result;
    const names: Record<string, string> = { chain: "Cadena cinética", impact: "Impacto (estimado)", ranges: "Rangos articulares", prep: "Preparación", finish: "Terminación" };
    const areas: AreaResult[] = (Object.keys(names) as (keyof typeof names)[]).map((k) => {
      const c = r.components[k as keyof typeof r.components];
      return {
        code: `bio_${k}`,
        name: names[k]!,
        score: c ? Math.round(c.value) / 10 : null,
        confidence: r.confidence,
        evaluated: c ? 1 : 0,
        total: 1,
        ...(c ? { ai: { score: Math.round(c.value) / 10, note: c.source === "measured" ? "medido del esqueleto (proyección 2D)" : "interpretación de la revisión del vídeo", measured: null } } : {}),
      };
    });
    const ruleIssues: Finding[] = r.rules
      .filter((x) => x.status === "confirmed")
      .map((x, i) => ({ indicator: `bio_rule_${x.code}`, label: `${x.label} (${x.evidence.length} evidencias medidas)`, score: 0, priority: 5 - i * 0.1 }));
    stored = {
      overall: r.score === null ? null : Math.round(r.score) / 10,
      confidence: r.confidence,
      areas,
      strengths: g?.strengths ?? [],
      issues: [
        ...warnings,
        ...ruleIssues,
        ...(g?.issues ?? []).map((x) => ({ ...x, label: `${x.label} (interpretación del vídeo)` })),
        ...(r.score === null ? [{ indicator: "bio_no_score", label: r.missingEssential.length ? `Sin nota global: faltan datos esenciales (${r.missingEssential.join(", ")}). Repite el vídeo con el cuerpo entero visible.` : "Sin nota global: no hay datos suficientes para puntuar con fiabilidad.", score: 0, priority: 9 }] : []),
      ],
    };
  } else if (g && g.overall !== null) {
    // Sin configuración del motor todavía: la valoración de la revisión del vídeo
    stored = { overall: g.overall, confidence: g.confidence, areas: g.areas, strengths: g.strengths, issues: [...warnings, ...g.issues] };
  } else {
    stored = {
      overall: null,
      confidence: 0,
      areas: [],
      strengths: [],
      issues: [...warnings, { indicator: "gno_unreviewed", label: "GNOHUB no ha podido revisar el vídeo: no hay nota. Vuelve a analizar el golpe.", score: 0, priority: 10 }],
    };
  }
  const { data: evaluation } = await supabase
    .from("vision_evaluations")
    .insert({
      analysis_id: analysis.id,
      user_id: user.id,
      methodology_id: methodology.id,
      overall: stored.overall,
      confidence: stored.confidence,
      areas: stored.areas,
      indicators: ev.indicators,
      strengths: stored.strengths,
      issues: stored.issues,
    })
    .select("id")
    .single();

  // Plan: nuevo, o adaptado a partir del activo (solo con la toma principal y si tenía calidad suficiente)
  if (evaluation && p.video.primary && p.video.inGlobal && (p.quality as { usable?: boolean }).usable) {
    const [player, library, { data: active }] = await Promise.all([
      playerContext(supabase, user.id),
      exerciseLibrary(supabase),
      supabase.from("vision_plans").select("id, focus").eq("user_id", user.id).eq("status", "active").maybeSingle(),
    ]);
    let previous: { focus: Focus[]; exerciseIds: string[]; adherence: number | null } | null = null;
    if (active) {
      const { data: sessions } = await supabase.from("vision_plan_sessions").select("done_at, exercises").eq("plan_id", active.id);
      const all = sessions ?? [];
      previous = {
        focus: active.focus as Focus[],
        exerciseIds: [...new Set(all.flatMap((s) => (s.exercises as { exercise_id: string }[]).map((e) => e.exercise_id)))],
        adherence: all.length ? all.filter((s) => s.done_at).length / all.length : null,
      };
    }
    const plan = buildPlan({
      evaluation: ev,
      config,
      library,
      player: { level: player.level, age: player.age, sessionsPerWeek: player.sessionsPerWeek, sessionMinutes: player.sessionMinutes },
      previous,
    });
    if (plan.focus.length > 0) {
      if (active) await supabase.from("vision_plans").update({ status: "replaced" }).eq("id", active.id);
      const today = todayIn("Europe/Madrid");
      const { data: newPlan } = await supabase
        .from("vision_plans")
        .insert({
          user_id: user.id,
          evaluation_id: evaluation.id,
          methodology_id: methodology.id,
          focus: plan.focus,
          starts_on: today,
          reevaluate_on: addDays(today, plan.reevaluateAfterDays),
          reason: active ? "Plan adaptado tras una nueva evaluación" : "Primer plan a partir de tu evaluación",
        })
        .select("id")
        .single();
      if (newPlan && plan.sessions.length) {
        await supabase.from("vision_plan_sessions").insert(
          plan.sessions.map((s) => ({ plan_id: newPlan.id, user_id: user.id, week: s.week, position: s.position, exercises: s.exercises })),
        );
      }
    } else if (active) {
      await supabase.from("vision_plans").update({ status: "completed" }).eq("id", active.id);
    }
  }
  refresh();
  return { id: analysis.id };
}

/** Borra el análisis (con todas sus tomas y vídeos guardados) y lleva a «Nuevo análisis». */
export async function deleteVideo(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const id = String(formData.get("id"));
  const { data: video } = await supabase.from("vision_videos").select("id, take_group").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!video) return;
  const { data: group } = video.take_group
    ? await supabase.from("vision_videos").select("id, storage_path").eq("user_id", user.id).eq("take_group", video.take_group)
    : await supabase.from("vision_videos").select("id, storage_path").eq("id", video.id);
  const paths = (group ?? []).map((g) => g.storage_path).filter((x): x is string => Boolean(x));
  if (paths.length) await supabase.storage.from("vision-videos").remove(paths);
  await supabase.from("vision_videos").delete().in("id", (group ?? []).map((g) => g.id));
  refresh();
  const locale = await getLocale();
  redirect({ href: "/vision/new", locale });
}

// Seguimiento del plan -------------------------------------------------------------------------------

export async function completeSession(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const effort = Number(formData.get("effort"));
  const { error } = await supabase
    .from("vision_plan_sessions")
    .update({
      done_at: new Date().toISOString(),
      effort: effort >= 1 && effort <= 10 ? effort : null,
      feeling: String(formData.get("feeling") ?? "").slice(0, 500) || null,
    })
    .eq("id", String(formData.get("id")));
  if (error) return { error: "generic" };
  refresh();
  return { success: "saved" };
}

// Administración: metodología, ejercicios y etiquetado --------------------------------------------------

export async function createMethodologyVersion(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  let json: unknown;
  try {
    json = JSON.parse(raw.config ?? "");
  } catch {
    return { error: "vision.invalid_json", values: keepValues(raw) };
  }
  const parsed = configSchema.safeParse(json);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { error: "vision.invalid_config", values: { ...keepValues(raw), detail: `${first?.path.join(".")}: ${first?.message}` } };
  }
  const { data: sport } = await supabase.from("sports").select("id").eq("code", "padel").single();
  const { data: last } = await supabase.from("vision_methodologies").select("version").order("version", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("vision_methodologies").insert({
    sport_id: sport!.id,
    version: (last?.version ?? 0) + 1,
    name: (raw.name ?? "").trim().slice(0, 120) || `Versión ${(last?.version ?? 0) + 1}`,
    notes: (raw.notes ?? "").slice(0, 4000) || null,
    config: parsed.data,
  });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  return { success: "added" };
}

export async function activateMethodology(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.rpc("vision_activate_methodology", { p_id: String(formData.get("id")) });
  refresh();
}

export async function saveExercise(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const targets = String(raw.targets ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const parsed = exerciseSchema.safeParse({ ...raw, targets, equipment: raw.equipment || undefined });
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const v = parsed.data;
  const { data: sport } = await supabase.from("sports").select("id").eq("code", "padel").single();
  const { error } = await supabase.from("vision_exercises").insert({
    sport_id: sport!.id,
    code: v.code,
    name: v.name,
    description: v.description,
    targets: v.targets,
    level_min: v.levelMin,
    level_max: v.levelMax,
    min_age: v.minAge,
    equipment: v.equipment ?? null,
    minutes: v.minutes,
    difficulty: v.difficulty,
    status: "active",
  });
  if (error) return { error: error.code === "23505" ? "duplicate" : error.code === "42501" ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  return { success: "added" };
}

export async function toggleExercise(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase
    .from("vision_exercises")
    .update({ status: formData.get("status") === "active" ? "archived" : "active" })
    .eq("id", String(formData.get("id")));
  refresh();
}

export async function addLabel(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const start = Math.round(Number(raw.start) * 1000);
  const end = Math.round(Number(raw.end) * 1000);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { fields: ["end"], values: keepValues(raw) };
  const { error } = await supabase.from("vision_labels").insert({
    video_id: raw.videoId,
    start_ms: start,
    end_ms: end,
    stroke: raw.stroke,
    quality: raw.quality,
    errors: String(raw.errors ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10),
    note: (raw.note ?? "").slice(0, 500) || null,
    labeled_by: user.id,
  });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  return { success: "added" };
}

export async function deleteLabel(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("vision_labels").delete().eq("id", String(formData.get("id")));
  refresh();
}

// Guías de golpes (pasos y posición biomecánica) ----------------------------------------------------

/**
 * Formato de los cuadros de texto (una línea por elemento):
 * - Pasos: «Título | explicación»
 * - Posición: «Fase | indicación | métrica | mínimo | máximo» (métrica y rango son opcionales)
 */
function parseLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter((parts) => parts.some(Boolean));
}

export async function saveStrokeGuide(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const num = (x: string | undefined) => (x === undefined || x === "" ? undefined : Number(x.replace(",", ".")));
  const parsed = strokeGuideSchema.safeParse({
    category: raw.category,
    active: raw.active === "on",
    stroke: raw.stroke,
    name: raw.name,
    requiredView: raw.requiredView,
    optionalViews: formData.getAll("optionalViews").map(String).filter((v) => v !== raw.requiredView),
    steps: parseLines(String(raw.steps ?? "")).map(([title = "", detail = "", joints]) => ({ title, detail, ...(joints ? { joints } : {}) })),
    positions: parseLines(String(raw.positions ?? "")).map(([phase = "", cue = "", metric, min, max, topic]) => ({
      phase,
      cue,
      metric: metric || undefined,
      min: num(min),
      max: num(max),
      topic: topic || undefined,
    })),
    objective: String(raw.objective ?? "").trim() || undefined,
    status: raw.status === "validated" ? "validated" : "draft",
  });
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const g = parsed.data;
  const { data, error } = await supabase
    .from("vision_stroke_guides")
    .update({
      name: g.name,
      required_view: g.requiredView,
      optional_views: g.optionalViews,
      steps: g.steps,
      positions: g.positions,
      status: g.status,
      objective: g.objective ?? null,
      category: g.category,
      active: g.active,
      updated_by: user.id,
    })
    .eq("stroke", g.stroke)
    .select("id");
  if (error || !data?.length) return { error: error?.code === "42501" || !data?.length ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  return { success: "saved" };
}

// Global o borrador -----------------------------------------------------------------------------

/** Añade un análisis (con todas sus tomas) a la evaluación global o lo deja en borrador. */
export async function setInGlobal(videoId: string, inGlobal: boolean): Promise<{ ok: boolean }> {
  const { supabase, user } = await getUser();
  if (!user || !/^[0-9a-f-]{36}$/.test(videoId)) return { ok: false };
  const { data: v } = await supabase.from("vision_videos").select("id, take_group").eq("id", videoId).eq("user_id", user.id).maybeSingle();
  if (!v) return { ok: false };
  const q = supabase.from("vision_videos").update({ in_global: inGlobal }).eq("user_id", user.id);
  const { error } = v.take_group ? await q.eq("take_group", v.take_group) : await q.eq("id", v.id);
  refresh();
  return { ok: !error };
}

// ¿Quieres aprender hoy? -------------------------------------------------------------------------

export type LearnAnswer = {
  question: string;
  hits: { id: string; kind: "article" | "stroke"; title: string; snippet: string; body: string }[];
  /** Datos del propio jugador sobre los golpes de la respuesta (su último análisis de cada uno). */
  mine: { stroke: string; analysisId: string; overall: number | null; date: string }[];
  answered: boolean;
  /** Respuesta redactada por IA (solo si el propietario la ha activado). */
  ai?: string | null;
  error?: string;
  /** IA propia: identificador local, fuentes y si sigue escribiendo. */
  id?: string;
  sources?: AiSource[];
  streaming?: boolean;
  /** Resumen del golpe con el que empieza el chat al abrirlo desde un análisis (id del análisis). */
  intro?: string;
};

/**
 * Responde con lo que hay en la memoria (sin IA generativa). La pregunta se guarda: las que no
 * encuentran respuesta le sirven al equipo técnico para completar la memoria.
 */
export async function askVision(question: string): Promise<LearnAnswer> {
  const { supabase, user } = await getUser();
  const q = String(question ?? "").trim().slice(0, 500);
  if (!user) return { question: q, hits: [], mine: [], answered: false, error: "notLoggedIn" };
  if (q.length < 2) return { question: q, hits: [], mine: [], answered: false, error: "vision_question_short" };
  const docs = await knowledgeDocs(supabase);
  const hits = searchKnowledge(q, docs, 3).filter((h) => h.score >= MIN_ANSWER_SCORE);
  const answered = hits.length > 0;
  const { error } = await supabase.from("vision_questions").insert({
    user_id: user.id,
    question: q,
    article_slugs: hits.map((h) => h.id),
    answered,
  });
  if (error?.message?.includes("rate_limited")) return { question: q, hits: [], mine: [], answered: false, error: "vision_rate_limited" };
  const byId = new Map(docs.map((d) => [d.id, d]));
  const strokes = hits.filter((h) => h.kind === "stroke").map((h) => h.id);
  const mine: LearnAnswer["mine"] = [];
  if (strokes.length) {
    const { data } = await supabase
      .from("vision_videos")
      .select("stroke, created_at, vision_analyses(id, vision_evaluations(overall))")
      .eq("user_id", user.id)
      .eq("take_primary", true)
      .in("stroke", strokes)
      .order("created_at", { ascending: false });
    type Row = { stroke: string; created_at: string; vision_analyses: { id: string; vision_evaluations: { overall: number | null } | { overall: number | null }[] | null }[] };
    for (const r of (data ?? []) as unknown as Row[]) {
      if (mine.some((m) => m.stroke === r.stroke) || !r.vision_analyses[0]) continue;
      const ev = r.vision_analyses[0].vision_evaluations;
      const overall = Array.isArray(ev) ? (ev[0]?.overall ?? null) : (ev?.overall ?? null);
      mine.push({ stroke: r.stroke, analysisId: r.vision_analyses[0].id, overall: overall === null ? null : Number(overall), date: r.created_at });
    }
  }
  const out = hits.map((h) => ({ id: h.id, kind: h.kind, title: h.title, snippet: h.snippet, body: byId.get(h.id)?.text ?? "" }));
  // Con IA (si el propietario la activa): la IA desarrolla la respuesta y usa como complemento la
  // metodología del entrenador y la base de GNOHUB
  const ai = (await aiEnabled(supabase))
    ? await aiAnswer(supabase, user.id, q, {
        coach: await coachMethodology(supabase, user.id),
        base: out,
        player: mine.map((m) => `${m.stroke}: ${m.overall ?? "sin nota"} /10 (${m.date.slice(0, 10)})`).join("\n"),
      })
    : null;
  return { question: q, mine, answered: answered || Boolean(ai), ai, hits: out };
}

// Memoria (equipo técnico) ----------------------------------------------------------------------

export async function saveKnowledge(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = knowledgeArticleSchema.safeParse({
    id: raw.id || undefined,
    slug: raw.slug,
    title: raw.title,
    category: raw.category,
    metric: raw.metric || undefined,
    strokeCategory: raw.strokeCategory || undefined,
    tags: String(raw.tags ?? "").split(",").map((x) => x.trim()).filter(Boolean),
    body: raw.body,
    status: raw.status === "validated" ? "validated" : "draft",
  });
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const a = parsed.data;
  const row = {
    slug: a.slug,
    title: a.title,
    category: a.category,
    metric: a.metric ?? null,
    stroke_category: a.strokeCategory ?? null,
    tags: a.tags,
    body: a.body,
    status: a.status,
    updated_by: user.id,
  };
  const { data, error } = a.id
    ? await supabase.from("vision_knowledge").update(row).eq("id", a.id).select("id")
    : await supabase.from("vision_knowledge").insert(row).select("id");
  if (error?.code === "23505") return { fields: ["slug"], values: keepValues(raw) };
  if (error || !data?.length) return { error: error?.code === "42501" || !data?.length ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  return { success: "saved" };
}

export async function deleteKnowledge(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("vision_knowledge").delete().eq("id", String(formData.get("id")));
  refresh();
}

// Entrenadores y metodología personalizada ------------------------------------------------------

export async function addCoach(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const email = String(formData.get("email") ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { fields: ["email"], values: { email } };
  const { error } = await supabase.rpc("vision_add_coach", { p_email: email });
  if (error?.message?.includes("not_a_coach")) return { error: "vision_not_a_coach", values: { email } };
  if (error?.message?.includes("coach_not_found")) return { error: "vision_coach_not_found", values: { email } };
  if (error) return { error: "generic", values: { email } };
  refresh();
  return { success: "saved" };
}

export async function removeCoach(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const other = String(formData.get("id"));
  await supabase.from("vision_coach_links").delete().or(`and(player_id.eq.${user.id},coach_id.eq.${other}),and(coach_id.eq.${user.id},player_id.eq.${other})`);
  refresh();
}

/** El archivo (si hay) ya lo ha subido el navegador del entrenador a «vision-methodology/<jugador>/…». */
export async function addPlayerMethodology(input: { playerId: string; title: string; body: string; filePath: string | null; fileName: string | null }): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const parsed = playerMethodologySchema.safeParse(input);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error) };
  if (input.filePath && !input.filePath.startsWith(`${parsed.data.playerId}/`)) return { error: "forbidden" };
  const { error } = await supabase.from("vision_player_methodology").insert({
    player_id: parsed.data.playerId,
    author_id: user.id,
    title: parsed.data.title,
    body: parsed.data.body,
    file_path: input.filePath,
    file_name: input.fileName?.slice(0, 200) ?? null,
  });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic" };
  refresh();
  return { success: "saved" };
}

export async function deletePlayerMethodology(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const id = String(formData.get("id"));
  const { data } = await supabase.from("vision_player_methodology").delete().eq("id", id).select("file_path");
  const path = data?.[0]?.file_path;
  if (path) await supabase.storage.from("vision-methodology").remove([path]);
  refresh();
}

// Área entrenador ---------------------------------------------------------------------------------

/** El jugador acepta o rechaza la invitación de un entrenador (o lo desvincula). */
export async function respondCoach(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const coach = String(formData.get("coach") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(coach)) return;
  await supabase.rpc("vision_respond_coach", { p_coach_id: coach, p_accept: formData.get("accept") === "1" });
  refresh();
}

/** El entrenador invita a un jugador por su nombre de usuario; el jugador lo acepta desde Vision. */
export async function invitePlayer(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const username = String(formData.get("username") ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!USERNAME.test(username)) return { fields: ["username"], values: { username } };
  const { error } = await supabase.rpc("vision_invite_player", { p_email: username });
  if (error?.message?.includes("not_a_coach")) return { error: "forbidden", values: { username } };
  if (error?.message?.includes("player_not_found")) return { error: "vision_username_not_found", values: { username } };
  if (error) return { error: "generic", values: { username } };
  refresh();
  return { success: "vision_invited" };
}

const USERNAME = /^[a-z0-9_.]{3,20}$/;

/** El jugador solicita la metodología de un entrenador escribiendo su nombre de usuario. */
export async function requestCoach(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const username = String(formData.get("username") ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!USERNAME.test(username)) return { fields: ["username"], values: { username } };
  const { error } = await supabase.rpc("vision_request_coach", { p_username: username });
  if (error?.message?.includes("coach_not_found")) return { error: "vision_username_not_found", values: { username } };
  if (error?.message?.includes("not_a_coach")) return { error: "vision_not_a_coach", values: { username } };
  if (error) return { error: "generic", values: { username } };
  refresh();
  return { success: "vision_requested" };
}

/** El entrenador acepta o rechaza la solicitud de un jugador. */
export async function respondPlayer(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const player = String(formData.get("player") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(player)) return;
  await supabase.rpc("vision_respond_player", { p_player_id: player, p_accept: formData.get("accept") === "1" });
  refresh();
}

/** El entrenador pone nombre a su metodología (lo ven sus alumnos). */
export async function saveMethodologyName(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2 || name.length > 60) return { fields: ["name"], values: { name } };
  const { error } = await supabase.from("vision_coach_methodologies").upsert({ coach_id: user.id, name }, { onConflict: "coach_id" });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic", values: { name } };
  refresh();
  return { success: "saved" };
}

/**
 * Guarda la versión del entrenador de un golpe (sustituye a la base para todos sus alumnos).
 * El editor envía los pasos y la posición como JSON.
 */
export async function saveCoachStrokeGuide(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const json = (k: string) => {
    try {
      return JSON.parse(String(formData.get(k) ?? "[]"));
    } catch {
      return null;
    }
  };
  const parsed = coachStrokeGuideSchema.safeParse({
    stroke: formData.get("stroke"),
    objective: String(formData.get("objective") ?? "").trim() || undefined,
    steps: json("steps"),
    positions: json("positions"),
  });
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error) };
  const g = parsed.data;
  const { error } = await supabase
    .from("vision_coach_stroke_guides")
    .upsert({ coach_id: user.id, stroke: g.stroke, steps: g.steps, positions: g.positions, objective: g.objective ?? null }, { onConflict: "coach_id,stroke" });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic" };
  refresh();
  return { success: "saved" };
}

/** El entrenador vuelve a la metodología base para ese golpe. */
export async function resetCoachStrokeGuide(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("vision_coach_stroke_guides").delete().eq("coach_id", user.id).eq("stroke", String(formData.get("stroke")));
  refresh();
}

// Ajustes del entrenador y planes ---------------------------------------------------------------

/** El entrenador decide si la posición biomecánica cuenta en la nota del golpe de sus alumnos. */
export async function saveCoachSettings(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("vision_coach_settings").upsert({ coach_id: user.id, include_position: formData.get("include") === "on", updated_at: new Date().toISOString() });
  refresh();
}

/** El equipo GNOHUB asigna el plan de Vision (gratuito o Pro) mientras el cobro no esté activado. */
export async function setVisionPlan(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const email = String(formData.get("email") ?? "").trim();
  const plan = formData.get("plan") === "pro" ? "pro" : "free";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { fields: ["email"], values: { email } };
  const { error } = await supabase.rpc("admin_set_vision_plan", { p_email: email, p_plan: plan });
  if (error?.message?.includes("user_not_found")) return { error: "vision_player_not_found", values: { email } };
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic", values: { email } };
  refresh();
  return { success: "saved" };
}

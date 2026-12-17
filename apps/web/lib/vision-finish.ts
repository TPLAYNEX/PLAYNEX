import "server-only";

import {
  addDays,
  applyMetricChecks,
  applyVisualAreas,
  buildPlan,
  decompressPose,
  evaluate,
  evaluateBiomech,
  gnoEvaluation,
  GNO_MIN_CONFIDENCE,
  measureStroke,
  parsePerspective,
  pointsEvaluation,
  reportFromEval,
  todayIn,
  visualCap,
  visualMetrics,
  type AreaResult,
  type BiomechConfig,
  type BiomechResult,
  type Finding,
  type Focus,
  type GnoReview,
  type Measurement,
  type Perspective,
  type VisualReview,
} from "@playnex/core";
import { revalidatePath } from "next/cache";
import type { getUser } from "@/lib/auth";
import { activeMethodology, exerciseLibrary, playerContext } from "@/lib/vision";
import { parseStoredReview, strokeProfile } from "@/lib/vision-visual";

/**
 * Cierre de un análisis (servidor): medidas, motor biomecánico, evaluación y plan. Lo usan la
 * acción de guardar (sin IA) y el trabajo en segundo plano de OpenAI cuando termina.
 * No es una acción de servidor: no se puede llamar desde el navegador.
 */
function refresh() {
  revalidatePath("/[locale]/vision", "layout");
  revalidatePath("/[locale]/admin/vision", "layout");
}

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
  /** Tiempos y fotogramas medidos en el navegador (para el Debug Lab). */
  perf?: Record<string, unknown> | null;
};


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

export async function completeAnalysis(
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
  // Idempotente: si un guardado anterior ya escribió las medidas, no se duplican
  const { count: savedMetrics } = await supabase.from("vision_metrics").select("id", { count: "exact", head: true }).eq("analysis_id", analysis.id);
  if (vm.length && !savedMetrics) {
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
  if (!savedMetrics) await supabase.from("vision_metrics").insert(metrics);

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
  if (!evaluation) return { error: "evaluation_insert" };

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


/**
 * RECUPERACIÓN sin coste: si un análisis tiene la evaluación de OpenAI guardada (puntos por
 * apartado) pero su nota se calculó sin ella (el navegador dejó de esperar antes de que llegara),
 * se rehace la evaluación con esa respuesta ya pagada y se reescribe el informe con lo evaluado.
 * No llama a OpenAI. Solo el dueño del análisis. Devuelve true si ha corregido algo.
 */
export async function recoverFromStoredReview(supabase: Awaited<ReturnType<typeof getUser>>["supabase"], userId: string, analysisId: string): Promise<boolean> {
  const [{ data: review }, { data: ev }] = await Promise.all([
    supabase.from("ai_analysis_reviews").select("content").eq("analysis_id", analysisId).eq("kind", "visual").maybeSingle(),
    supabase.from("vision_evaluations").select("id, user_id, areas, issues").eq("analysis_id", analysisId).maybeSingle(),
  ]);
  if (!review?.content || !ev || ev.user_id !== userId) return false;
  const { gno, points } = parseStoredReview(review.content);
  if (!points || !gno) return false;
  if (((ev.areas ?? []) as AreaResult[]).some((a) => a.code.startsWith("pts_"))) return false;
  const pe = pointsEvaluation({
    points: points.points,
    total: points.total,
    overall_confidence: points.overall_confidence,
    gno: { errors: [], strengths: gno.strengths.map((x) => ({ note: x.note, confidence: x.confidence })) },
  });
  const g = gnoEvaluation(gno);
  const warnings = ((ev.issues ?? []) as Finding[]).filter((i) => i.indicator === "ai_visible" || i.indicator === "ai_match");
  const { error } = await supabase
    .from("vision_evaluations")
    .update({
      overall: pe.overall,
      confidence: pe.confidence,
      areas: pe.areas,
      strengths: pe.strengths,
      issues: [
        ...warnings,
        ...g.issues,
        ...(pe.overall === null ? [{ indicator: "pts_no_score", label: "Sin nota global: en este vídeo no se pueden evaluar suficientes apartados. Repite el vídeo desde la perspectiva recomendada y con el cuerpo entero visible.", score: 0, priority: 9 }] : []),
      ],
    })
    .eq("id", ev.id);
  if (error) return false;
  const stored = JSON.parse(review.content) as Parameters<typeof reportFromEval>[0];
  await supabase.from("ai_analysis_reviews").delete().eq("analysis_id", analysisId).eq("kind", "complement");
  await supabase.from("ai_analysis_reviews").insert({ analysis_id: analysisId, kind: "complement", content: reportFromEval(stored), model: "gnohub-report" });
  refresh();
  return true;
}

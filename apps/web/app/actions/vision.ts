"use server";

import { addDays, buildPlan, evaluate, todayIn, type Focus } from "@playnex/core";
import { exerciseSchema, fieldsWithErrors, methodologyConfigSchema as configSchema, STROKES, strokeGuideSchema, visionProfileSchema } from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import { formToObject, keepValues, type FormState } from "@/lib/forms";
import { activeMethodology, exerciseLibrary, playerContext, POSE_MODEL } from "@/lib/vision";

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
    /** Todas las tomas de un mismo golpe comparten grupo; la principal es la obligatoria. */
    takeGroup: string;
    primary: boolean;
  };
  contactT: number | null;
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
export async function saveAnalysis(payload: AnalysisPayload): Promise<{ id?: string; error?: string }> {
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
  });
  if (vErr) return { error: vErr.message.includes("account_suspended") ? "accountSuspended" : "generic" };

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
      contact_t: p.contactT !== null && Number.isFinite(p.contactT) && p.contactT >= 0 ? Math.round(p.contactT * 100) / 100 : null,
    })
    .select("id")
    .single();
  if (aErr || !analysis) return { error: "generic" };

  const metrics = p.metrics.map((m) => ({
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

  // Evaluación con la versión vigente de la metodología
  const ev = evaluate(
    p.metrics.map((m) => ({ ...m, value: m.kind === "not_evaluable" ? null : m.value })),
    config,
  );
  const { data: evaluation } = await supabase
    .from("vision_evaluations")
    .insert({
      analysis_id: analysis.id,
      user_id: user.id,
      methodology_id: methodology.id,
      overall: ev.overall,
      confidence: ev.confidence,
      areas: ev.areas,
      indicators: ev.indicators,
      strengths: ev.strengths,
      issues: ev.issues,
    })
    .select("id")
    .single();

  // Plan: nuevo, o adaptado a partir del activo (solo con la toma principal y si tenía calidad suficiente)
  if (evaluation && p.video.primary && (p.quality as { usable?: boolean }).usable) {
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

export async function deleteVideo(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const id = String(formData.get("id"));
  const { data: video } = await supabase.from("vision_videos").select("storage_path").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!video) return;
  if (video.storage_path) await supabase.storage.from("vision-videos").remove([video.storage_path]);
  await supabase.from("vision_videos").delete().eq("id", id);
  refresh();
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
    stroke: raw.stroke,
    name: raw.name,
    requiredView: raw.requiredView,
    optionalViews: formData.getAll("optionalViews").map(String).filter((v) => v !== raw.requiredView),
    steps: parseLines(String(raw.steps ?? "")).map(([title = "", ...rest]) => ({ title, detail: rest.join(" | ") })),
    positions: parseLines(String(raw.positions ?? "")).map(([phase = "", cue = "", metric, min, max]) => ({
      phase,
      cue,
      metric: metric || undefined,
      min: num(min),
      max: num(max),
    })),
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
      updated_by: user.id,
    })
    .eq("stroke", g.stroke)
    .select("id");
  if (error || !data?.length) return { error: error?.code === "42501" || !data?.length ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  return { success: "saved" };
}

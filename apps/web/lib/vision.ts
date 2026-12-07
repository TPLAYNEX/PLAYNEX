import "server-only";
import type { Evaluation, Exercise, Focus, MethodologyConfig, Metric } from "@playnex/core";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

/** Versiones de los modelos y algoritmos (se guardan en cada análisis). */
export const POSE_MODEL = { name: "mediapipe-pose-landmarker-lite", version: "0.10.14" } as const;

export type Methodology = { id: string; version: number; name: string; status: string; config: MethodologyConfig; notes: string | null; created_at: string };

export async function activeMethodology(supabase: DB): Promise<Methodology | null> {
  const { data } = await supabase
    .from("vision_methodologies")
    .select("id, version, name, status, config, notes, created_at, sports!inner(code)")
    .eq("status", "active")
    .eq("sports.code", "padel")
    .maybeSingle();
  return (data as unknown as Methodology | null) ?? null;
}

export async function exerciseLibrary(supabase: DB): Promise<Exercise[]> {
  const { data } = await supabase
    .from("vision_exercises")
    .select("id, code, name, targets, level_min, level_max, min_age, minutes, difficulty")
    .eq("status", "active");
  return ((data ?? []) as Exercise[]).map((e) => ({ ...e, level_min: Number(e.level_min), level_max: Number(e.level_max) }));
}

/** Nivel, edad y disponibilidad del jugador (con valores prudentes si faltan). */
export async function playerContext(supabase: DB, userId: string) {
  const [{ data: profile }, { data: vp }, { data: level }] = await Promise.all([
    supabase.from("profiles").select("birth_date, dominant_hand").eq("id", userId).single(),
    supabase.from("vision_profiles").select("experience_years, goals, sessions_per_week, session_minutes").eq("user_id", userId).maybeSingle(),
    supabase.from("player_sport_profiles").select("level, sports!inner(code)").eq("user_id", userId).eq("sports.code", "padel").maybeSingle(),
  ]);
  const age = profile?.birth_date ? Math.floor((Date.now() - Date.parse(profile.birth_date)) / (365.25 * 86400000)) : null;
  return {
    age,
    dominantHand: (profile?.dominant_hand as "right" | "left" | null) ?? null,
    level: level ? Number(level.level) : 2.5,
    hasLevel: Boolean(level),
    profile: vp,
    sessionsPerWeek: vp?.sessions_per_week ?? 2,
    sessionMinutes: vp?.session_minutes ?? 60,
  };
}

export type StoredEvaluation = Omit<Evaluation, "overall" | "confidence"> & {
  id: string;
  analysis_id: string;
  overall: number | null;
  confidence: number;
  methodology_id: string;
  created_at: string;
};

export type StoredPlan = {
  id: string;
  status: "active" | "completed" | "replaced";
  focus: Focus[];
  starts_on: string;
  reevaluate_on: string;
  reason: string | null;
  evaluation_id: string | null;
  created_at: string;
};

export type StoredMetric = Metric & { analysis_id: string };

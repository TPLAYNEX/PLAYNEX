import "server-only";
import type { Evaluation, Exercise, Focus, KnowledgeArticle, MethodologyConfig, Metric, SearchDoc, StrokeGuide } from "@playnex/core";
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

/** Guías de los golpes (toma obligatoria/opcionales, pasos y posición biomecánica). */
export async function strokeGuides(supabase: DB): Promise<StrokeGuide[]> {
  const { data } = await supabase
    .from("vision_stroke_guides")
    .select("stroke, name, category, active, sort, required_view, optional_views, steps, positions, status, objective, sports!inner(code)")
    .eq("sports.code", "padel")
    .order("sort");
  return ((data ?? []) as unknown as StrokeGuide[]).map(({ stroke, name, category, active, required_view, optional_views, steps, positions, status, objective }) => ({
    stroke, name, category, active, required_view, optional_views, steps, positions, status, objective,
  }));
}

/** Memoria de metodología (artículos). */
export async function knowledgeArticles(supabase: DB): Promise<(KnowledgeArticle & { id: string; status: string; sort: number })[]> {
  const { data } = await supabase
    .from("vision_knowledge")
    .select("id, slug, title, category, metric, stroke_category, tags, body, status, sort")
    .order("category")
    .order("sort");
  return (data ?? []) as (KnowledgeArticle & { id: string; status: string; sort: number })[];
}

/** Todo lo que puede responder «¿Quieres aprender hoy?»: memoria + guías de golpes activas. */
export async function knowledgeDocs(supabase: DB): Promise<SearchDoc[]> {
  const [articles, guides] = await Promise.all([knowledgeArticles(supabase), strokeGuides(supabase)]);
  return [
    ...articles.map((a) => ({ id: a.slug, kind: "article" as const, title: a.title, text: a.body, tags: a.tags })),
    ...guides
      .filter((g) => g.active)
      .map((g) => ({
        id: g.stroke,
        kind: "stroke" as const,
        title: g.name,
        // El objetivo va primero: «¿Qué quieres aprender hoy?» lo usa para explicar para qué sirve cada golpe
        text: [
          ...(g.objective ? [`Objetivo: ${g.objective}`] : []),
          ...g.steps.map((s, i) => `${i + 1}. ${s.title}: ${s.detail}${s.joints ? ` (Mecánica: ${s.joints})` : ""}`),
          ...g.positions.map((p) => `• ${p.phase}: ${p.cue}`),
        ].join("\n"),
        tags: [g.name, "objetivo"],
      })),
  ];
}

/** ¿Puede este usuario hacer de entrenador (club/organización o equipo PuntoLab)? */
export async function canCoach(supabase: DB, userId: string): Promise<boolean> {
  const [{ data: m }, { data: r }] = await Promise.all([
    supabase.from("organization_members").select("role, organizations!inner(status)").eq("user_id", userId).in("role", ["owner", "manager", "coach"]).eq("organizations.status", "active").limit(1),
    supabase.from("platform_roles").select("user_id").eq("user_id", userId).limit(1),
  ]);
  return Boolean(m?.length || r?.length);
}

export type PlayerMethodologyItem = { id: string; title: string; body: string; file_path: string | null; file_name: string | null; created_at: string; author_id: string; url: string | null };

/** Metodología personalizada de un jugador, con enlaces temporales a los archivos. */
export async function playerMethodology(supabase: DB, playerId: string): Promise<PlayerMethodologyItem[]> {
  const { data } = await supabase
    .from("vision_player_methodology")
    .select("id, title, body, file_path, file_name, created_at, author_id")
    .eq("player_id", playerId)
    .order("created_at", { ascending: false });
  const items = (data ?? []) as Omit<PlayerMethodologyItem, "url">[];
  return Promise.all(
    items.map(async (i) => {
      if (!i.file_path) return { ...i, url: null };
      const { data: signed } = await supabase.storage.from("vision-methodology").createSignedUrl(i.file_path, 3600);
      return { ...i, url: signed?.signedUrl ?? null };
    }),
  );
}

/**
 * Metodología de entrenador para la IA: la propia si quien pregunta es entrenador con golpes
 * personalizados; si no, la de su entrenador (vínculo activo). Texto con objetivo y pasos por golpe.
 */
export async function coachMethodology(
  supabase: DB,
  userId: string,
): Promise<{ name: string; text: string } | null> {
  const { data: links } = await supabase.rpc("vision_my_coaching");
  const rows = (links ?? []) as { player_id: string; coach_id: string; coach_name: string; status: string; methodology_name?: string | null }[];
  const own = await supabase.from("vision_coach_stroke_guides").select("stroke, steps, objective").eq("coach_id", userId);
  let guides = (own.data ?? []) as { stroke: string; steps: { title: string; detail?: string }[]; objective?: string | null }[];
  let name = "";
  if (guides.length) {
    const { data: m } = await supabase.from("vision_coach_methodologies").select("name").eq("coach_id", userId).maybeSingle();
    name = (m?.name as string | undefined) ?? "propia";
  } else {
    const link = rows.find((l) => l.player_id === userId && l.status === "active");
    if (!link) return null;
    const { data } = await supabase.from("vision_coach_stroke_guides").select("stroke, steps, objective").eq("coach_id", link.coach_id);
    guides = (data ?? []) as typeof guides;
    name = link.methodology_name || link.coach_name;
  }
  if (!guides.length) return null;
  const text = guides
    .slice(0, 40)
    .map((g) => {
      const steps = (g.steps ?? []).map((st, i) => `${i + 1}. ${st.title}${st.detail ? `: ${st.detail}` : ""}`).join("\n");
      return `### ${g.stroke}${g.objective ? `\nObjetivo: ${g.objective}` : ""}\n${steps}`;
    })
    .join("\n\n")
    .slice(0, 12000);
  return { name, text };
}

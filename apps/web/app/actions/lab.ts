"use server";

import { POINTS_KEYS } from "@playnex/core";
import { revalidatePath } from "next/cache";
import { getPlatformRole, getUser } from "@/lib/auth";

/** Valoraciones de referencia de entrenadores (solo el equipo; NUNCA se envían al modelo). */
async function staff() {
  const { supabase, user } = await getUser();
  if (!user) return null;
  return (await getPlatformRole(supabase, user.id).catch(() => null)) ? { supabase, user } : null;
}

export async function saveLabReference(formData: FormData): Promise<void> {
  const s = await staff();
  if (!s) return;
  const analysisId = String(formData.get("analysis_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(analysisId)) return;
  const coach = String(formData.get("coach") ?? "").trim().slice(0, 120);
  const scores: Record<string, number> = {};
  for (const k of POINTS_KEYS) {
    const v = String(formData.get(k) ?? "").replace(",", ".");
    if (v.trim() && Number.isFinite(Number(v))) scores[k] = Math.max(0, Math.min(10, Number(v)));
  }
  if (!coach || !Object.keys(scores).length) return;
  await s.supabase.from("vision_lab_references").insert({ analysis_id: analysisId, coach_name: coach, scores, explanation: String(formData.get("explanation") ?? "").slice(0, 4000) || null, created_by: s.user.id });
  revalidatePath("/[locale]/admin/vision/lab", "page");
}

export async function deleteLabReference(formData: FormData): Promise<void> {
  const s = await staff();
  if (!s) return;
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await s.supabase.from("vision_lab_references").delete().eq("id", id);
  revalidatePath("/[locale]/admin/vision/lab", "page");
}

/**
 * Valoración MANUAL de una prueba del laboratorio (errores inventados o injustificados, calidad de
 * correcciones y de evidencias). Es del equipo: no cambia ninguna nota ni se envía al modelo.
 */
export async function saveLabRunReview(formData: FormData): Promise<void> {
  const s = await staff();
  if (!s) return;
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const int = (k: string, lo: number, hi: number) => {
    const v = String(formData.get(k) ?? "").trim();
    return v && Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : null;
  };
  const review = {
    invented: int("invented", 0, 50),
    unjustified: int("unjustified", 0, 50),
    corrections: int("corrections", 1, 5),
    evidence: int("evidence", 1, 5),
    note: String(formData.get("note") ?? "").trim().slice(0, 1500) || null,
    by: s.user.id,
    at: new Date().toISOString(),
  };
  await s.supabase.from("vision_lab_runs").update({ review }).eq("id", id);
  revalidatePath("/[locale]/admin/vision/lab", "page");
}

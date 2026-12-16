"use server";

import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import type { FormState } from "@/lib/forms";

/**
 * Un entrenador experto (o el equipo) confirma, rechaza o modifica un diagnóstico. Se guarda como
 * dato de VALIDACIÓN: no cambia automáticamente los rangos ni las reglas generales (eso se hace con
 * una nueva versión de la configuración, después de revisarlo). La base de datos comprueba el permiso.
 */
export async function saveDiagnosisReview(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const analysisId = String(formData.get("analysisId") ?? "");
  const playerId = String(formData.get("playerId") ?? "");
  const itemKey = String(formData.get("itemKey") ?? "").slice(0, 80);
  const itemLabel = String(formData.get("itemLabel") ?? "").slice(0, 500);
  const verdict = String(formData.get("verdict") ?? "");
  const modified = String(formData.get("modified") ?? "").trim().slice(0, 1000) || null;
  const comment = String(formData.get("comment") ?? "").trim().slice(0, 2000) || null;
  if (!/^[0-9a-f-]{36}$/.test(analysisId) || !/^[0-9a-f-]{36}$/.test(playerId) || !["confirm", "reject", "modify"].includes(verdict)) return { error: "generic" };
  if (verdict === "modify" && !modified) return { error: "generic", fields: ["modified"] };
  const { error } = await supabase.from("vision_diagnosis_reviews").upsert(
    { analysis_id: analysisId, player_id: playerId, item_key: itemKey, item_label: itemLabel, verdict, modified_text: verdict === "modify" ? modified : null, comment, reviewer_id: user.id, updated_at: new Date().toISOString() },
    { onConflict: "analysis_id,item_key,reviewer_id" },
  );
  if (error) return { error: "generic" };
  revalidatePath("/[locale]/admin/vision/validate/[id]", "page");
  return { success: "saved" };
}

/** Un entrenador o el equipo verifica el golpe de una muestra de entrenamiento (etiqueta aparte). */
export async function verifyTrainingLabel(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const videoId = String(formData.get("videoId") ?? "");
  const stroke = String(formData.get("stroke") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000) || null;
  if (!/^[0-9a-f-]{36}$/.test(videoId) || !/^[a-z0-9_]{2,40}$/.test(stroke)) return { error: "generic" };
  const { data, error } = await supabase
    .from("vision_training_samples")
    .update({ verified_stroke: stroke, verified_by: user.id, verified_at: new Date().toISOString(), verification_note: note })
    .eq("video_id", videoId)
    .select("id");
  if (error || !data?.length) return { error: "generic" };
  revalidatePath("/[locale]/admin/vision/validate/[id]", "page");
  return { success: "saved" };
}

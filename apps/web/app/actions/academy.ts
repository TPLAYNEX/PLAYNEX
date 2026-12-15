"use server";

import { parseExercises } from "@playnex/core";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import type { FormState } from "@/lib/forms";

const UUID = /^[0-9a-f-]{36}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function refresh() {
  revalidatePath("/[locale]/academy", "layout");
}

/** Crear una academia: quien la crea queda como propietario. */
export async function createAcademy(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2 || name.length > 120) return { fields: ["name"], values: { name } };
  const { data, error } = await supabase.from("academies").insert({ name, owner_id: user.id }).select("id").single();
  if (error || !data) return { error: "generic", values: { name } };
  refresh();
  const locale = await getLocale();
  redirect({ href: { pathname: "/academy", query: { a: data.id } }, locale });
  return {};
}

/** Invitar a un entrenador o jugador por el email de su cuenta de PuntoLab. */
export async function inviteMember(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const academyId = String(formData.get("academyId") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = formData.get("role") === "coach" ? "coach" : "player";
  if (!UUID.test(academyId)) return { error: "generic" };
  if (!EMAIL.test(email)) return { fields: ["email"], values: { email, role } };
  const { error } = await supabase.rpc("academy_invite", { p_academy: academyId, p_email: email, p_role: role });
  if (error?.message?.includes("user_not_found")) return { error: "academy_user_not_found", values: { email, role } };
  if (error?.message?.includes("already_member")) return { error: "academy_already_member", values: { email, role } };
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic", values: { email, role } };
  refresh();
  return { success: "academy_invited" };
}

/** El invitado acepta o rechaza la invitación. */
export async function respondAcademy(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const academyId = String(formData.get("academyId") ?? "");
  if (!UUID.test(academyId)) return;
  await supabase.rpc("academy_respond", { p_academy: academyId, p_accept: formData.get("accept") === "1" });
  refresh();
}

/** Quitar a un miembro (el equipo técnico) o salir de la academia (uno mismo). */
export async function removeMember(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const academyId = String(formData.get("academyId") ?? "");
  const userId = String(formData.get("userId") ?? "");
  if (!UUID.test(academyId) || !UUID.test(userId)) return;
  await supabase.from("academy_members").delete().eq("academy_id", academyId).eq("user_id", userId);
  refresh();
}

/**
 * Crear o editar un entrenamiento y enviarlo a los miembros elegidos.
 * Los ejercicios llegan como JSON desde el editor.
 */
export async function saveTraining(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const academyId = String(formData.get("academyId") ?? "");
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 4000);
  if (!UUID.test(academyId) || (id && !UUID.test(id))) return { error: "generic" };
  if (title.length < 2 || title.length > 160) return { fields: ["title"] };
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("exercises") ?? "[]"));
  } catch {
    return { error: "generic" };
  }
  const parsed = parseExercises(raw);
  if ("error" in parsed) return { error: "academy_exercise_invalid", values: { row: String(parsed.row) } };
  if (!parsed.exercises.length) return { error: "academy_exercise_empty" };

  const row = { title, notes: notes || null, exercises: parsed.exercises, updated_at: new Date().toISOString() };
  let trainingId = id;
  if (id) {
    const { data, error } = await supabase.from("academy_trainings").update(row).eq("id", id).eq("academy_id", academyId).select("id");
    if (error || !data?.length) return { error: "forbidden" };
  } else {
    const { data, error } = await supabase.from("academy_trainings").insert({ ...row, academy_id: academyId, created_by: user.id }).select("id").single();
    if (error || !data) return { error: error?.code === "42501" ? "forbidden" : "generic" };
    trainingId = data.id;
  }

  // Destinatarios: se añaden los nuevos y se retiran los desmarcados
  const wanted = new Set(formData.getAll("assign").map(String).filter((x) => UUID.test(x)));
  const { data: current } = await supabase.from("academy_training_assignments").select("user_id").eq("training_id", trainingId);
  const have = new Set((current ?? []).map((r) => r.user_id as string));
  const add = [...wanted].filter((u) => !have.has(u)).map((u) => ({ training_id: trainingId, user_id: u, assigned_by: user.id }));
  const drop = [...have].filter((u) => !wanted.has(u));
  if (add.length) await supabase.from("academy_training_assignments").insert(add);
  if (drop.length) await supabase.from("academy_training_assignments").delete().eq("training_id", trainingId).in("user_id", drop);

  refresh();
  const locale = await getLocale();
  redirect({ href: { pathname: "/academy", query: { a: academyId, saved: "1" } }, locale });
  return {};
}

export async function deleteTraining(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return;
  await supabase.from("academy_trainings").delete().eq("id", id);
  refresh();
}

/** Observaciones del entrenador sobre un jugador (la IA las usa para afinar su propuesta). */
export async function savePlayerNotes(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const academyId = String(formData.get("academyId") ?? "");
  const playerId = String(formData.get("playerId") ?? "");
  const notes = String(formData.get("notes") ?? "").slice(0, 8000);
  if (!UUID.test(academyId) || !UUID.test(playerId)) return { error: "generic" };
  const { error } = await supabase
    .from("academy_player_notes")
    .upsert({ academy_id: academyId, player_id: playerId, notes, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "academy_id,player_id" });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic", values: { notes } };
  refresh();
  return { success: "saved" };
}

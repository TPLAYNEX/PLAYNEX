"use server";

import { localToUtc, timeToMinutes } from "@playnex/core";
import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import type { FormState } from "@/lib/forms";

const UUID = /^[0-9a-f-]{36}$/;

/** El entrenador envía una tarea técnica o táctica a un miembro del club o a un alumno. */
export async function sendTeamTask(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const values = {
    organizationId: String(formData.get("organizationId") ?? ""),
    assigneeId: String(formData.get("assigneeId") ?? ""),
    kind: String(formData.get("kind") ?? ""),
    title: String(formData.get("title") ?? "").trim(),
    body: String(formData.get("body") ?? "").trim(),
    dueOn: String(formData.get("dueOn") ?? ""),
  };
  const fields: string[] = [];
  if (!UUID.test(values.assigneeId)) fields.push("assignee");
  if (!["technical", "tactical"].includes(values.kind)) fields.push("kind");
  if (values.title.length < 2 || values.title.length > 120) fields.push("title");
  if (values.body.length > 2000) fields.push("body");
  if (values.dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(values.dueOn)) fields.push("date");
  if (fields.length) return { fields, values };
  const { error } = await supabase.rpc("send_team_task", {
    p_org_id: values.organizationId,
    p_assignee_id: values.assigneeId,
    p_kind: values.kind,
    p_title: values.title,
    p_body: values.body || undefined,
    p_due_on: values.dueOn || undefined,
  });
  if (error) {
    if (error.message.includes("invalid_assignee")) return { fields: ["assignee"], values };
    return { error: error.code === "42501" ? "forbidden" : "generic", values };
  }
  revalidatePath("/[locale]/club/[slug]/tasks", "page");
  return { success: "taskSent" };
}

export async function deleteTeamTask(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("team_tasks").delete().eq("id", String(formData.get("id")));
  revalidatePath("/[locale]/club/[slug]/tasks", "page");
}

/** Quien recibe la tarea la marca como hecha o pendiente. */
export async function toggleTaskDone(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.rpc("set_team_task_done", { p_task_id: String(formData.get("id")), p_done: formData.get("done") === "1" });
  revalidatePath("/[locale]/account/tasks", "page");
}

export async function markNotificationsRead(): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
  revalidatePath("/[locale]", "layout");
}

/** Tramo horario de un torneo (fecha + hora de inicio y fin, en la zona horaria del club). */
export async function addTournamentSlot(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const date = String(formData.get("date") ?? "");
  const from = String(formData.get("from") ?? "");
  const to = String(formData.get("to") ?? "");
  const tz = String(formData.get("timeZone") ?? "Europe/Madrid");
  const label = String(formData.get("label") ?? "").trim().slice(0, 60);
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { fields: ["date"] };
  if (!time.test(from) || !time.test(to) || to <= from) return { fields: ["time"] };
  const startsAt = localToUtc(date, timeToMinutes(from), tz)?.toISOString();
  const endsAt = localToUtc(date, timeToMinutes(to), tz)?.toISOString();
  if (!startsAt || !endsAt) return { fields: ["time"] };
  const { error } = await supabase
    .from("tournament_time_slots")
    .insert({ tournament_id: tournamentId, starts_at: startsAt, ends_at: endsAt, label: label || null });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic" };
  revalidatePath("/[locale]/tournaments/[id]", "page");
  return { success: "added" };
}

export async function deleteTournamentSlot(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("tournament_time_slots").delete().eq("id", String(formData.get("id")));
  revalidatePath("/[locale]/tournaments/[id]", "page");
}

/** Guarda la ruta de la imagen ya subida (o la quita). */
export async function setTournamentImage(tournamentId: string, path: string | null): Promise<{ ok: boolean }> {
  const { supabase, user } = await getUser();
  if (!user) return { ok: false };
  const { error } = await supabase.rpc("set_tournament_image", { p_tournament_id: tournamentId, p_path: path ?? undefined });
  revalidatePath("/[locale]/tournaments/[id]", "page");
  return { ok: !error };
}

/** Avisa a los jugadores del club o a los de clubes a menos de 100 km. */
export async function notifyTournament(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const { data, error } = await supabase.rpc("notify_tournament", {
    p_tournament_id: String(formData.get("tournamentId") ?? ""),
    p_audience: String(formData.get("audience") ?? ""),
  });
  if (error) {
    if (error.message.includes("not_published")) return { error: "notPublished" };
    return { error: error.code === "42501" ? "forbidden" : "generic" };
  }
  return { success: Number(data) > 0 ? "notified" : "notifiedNone" };
}

/** Guarda un tutorial ya subido al almacenamiento. */
export async function addTutorial(input: { stroke: string; title: string; path: string }): Promise<{ ok: boolean }> {
  const { supabase, user } = await getUser();
  if (!user) return { ok: false };
  const { error } = await supabase
    .from("vision_tutorials")
    .insert({ stroke: input.stroke, title: input.title.trim().slice(0, 120), video_path: input.path });
  revalidatePath("/[locale]/vision/tutorials", "page");
  return { ok: !error };
}

export async function deleteTutorial(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  const id = String(formData.get("id"));
  const { data } = await supabase.from("vision_tutorials").select("video_path").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (data) {
    await supabase.storage.from("vision-tutorials").remove([data.video_path]);
    await supabase.from("vision_tutorials").delete().eq("id", id);
  }
  revalidatePath("/[locale]/vision/tutorials", "page");
}

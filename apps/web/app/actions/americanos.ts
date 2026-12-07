"use server";

import { americanoSchedule, isValidAmericanoScore, localToUtc, timeToMinutes } from "@playnex/core";
import { americanoSchema, fieldsWithErrors, guestSchema } from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { americanoErrorKey, type AmericanoView } from "@/lib/americanos";
import { formToObject, keepValues, type FormState } from "@/lib/forms";

function refresh() {
  revalidatePath("/[locale]/americanos", "page");
  revalidatePath("/[locale]/americanos/[id]", "page");
}

export async function createAmericano(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = americanoSchema.safeParse({ ...raw, rounds: raw.rounds ?? "" });
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const v = parsed.data;
  const tz = raw.timeZone || "Europe/Madrid";
  const startsAt = localToUtc(v.date, timeToMinutes(v.time), tz);
  if (!startsAt) return { fields: ["time"], values: keepValues(raw) };
  const { data: sport } = await supabase.from("sports").select("id").eq("code", "padel").single();
  const { data, error } = await supabase
    .from("americanos")
    .insert({
      sport_id: sport!.id,
      name: v.name,
      location_name: v.locationName,
      starts_at: startsAt.toISOString(),
      time_zone: tz,
      max_players: v.maxPlayers,
      points_per_match: v.pointsPerMatch,
      rounds: v.rounds ?? null,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return { error: "generic", values: keepValues(raw) };
  // Quien organiza juega por defecto
  await supabase.rpc("join_americano", { p_americano_id: data.id });
  refresh();
  const locale = await getLocale();
  return redirect({ href: `/americanos/${data.id}`, locale });
}

export async function addGuest(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = guestSchema.safeParse(raw);
  if (!parsed.success) return { fields: ["guestName"], values: keepValues(raw) };
  const { data: a } = await supabase.rpc("get_americano", { p_americano_id: raw.americanoId });
  const am = a as AmericanoView | null;
  if (!am) return { error: "generic" };
  if (am.players.length >= am.max_players) return { error: "americano.americano_full" };
  if (am.matches.length > 0) return { error: "americano.americano_closed" };
  const { error } = await supabase.from("americano_players").insert({ americano_id: am.id, guest_name: parsed.data.guestName });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic" };
  refresh();
  return { success: "added" };
}

export async function removeAmericanoPlayer(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("americano_players").delete().eq("id", String(formData.get("id")));
  refresh();
}

export async function joinAmericano(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const { error } = await supabase.rpc("join_americano", { p_americano_id: String(formData.get("id")) });
  if (error) return { error: americanoErrorKey(error.message) };
  refresh();
  return { success: "joined" };
}

export async function generateAmericanoRounds(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const { data } = await supabase.rpc("get_americano", { p_americano_id: String(formData.get("id")) });
  const am = data as AmericanoView | null;
  if (!am || am.created_by !== user.id) return { error: "forbidden" };
  if (am.players.length < 4 || am.players.length % 4 !== 0) return { error: "americano.players_multiple_of_4" };
  if (am.matches.some((m) => m.score1 !== null)) return { error: "americano.americano_closed" };

  // Orden aleatorio para que las parejas no dependan del orden de inscripción
  const ids = am.players.map((p) => p.id).sort(() => Math.random() - 0.5);
  const schedule = americanoSchedule(ids, am.rounds ?? undefined);
  await supabase.from("americano_matches").delete().eq("americano_id", am.id);
  const { error } = await supabase.from("americano_matches").insert(
    schedule.map((m) => ({
      americano_id: am.id,
      round: m.round,
      court: m.court,
      team1_p1: m.team1[0],
      team1_p2: m.team1[1],
      team2_p1: m.team2[0],
      team2_p2: m.team2[1],
    })),
  );
  if (error) return { error: "generic" };
  await supabase.from("americanos").update({ status: "in_progress" }).eq("id", am.id);
  refresh();
  return { success: "roundsGenerated" };
}

export async function saveAmericanoScore(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const s1 = Number(raw.score1);
  const s2 = Number(raw.score2);
  if (!isValidAmericanoScore(s1, s2, Number(raw.points))) return { error: "americano.invalid_score", values: raw };
  const { data, error } = await supabase
    .from("americano_matches")
    .update({ score1: s1, score2: s2 })
    .eq("id", raw.matchId ?? "")
    .select("id");
  if (error) return { error: americanoErrorKey(error.message), values: raw };
  if (!data?.length) return { error: "forbidden" };
  refresh();
  return {};
}

export async function setAmericanoStatus(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  const status = String(formData.get("status"));
  if (!["open", "in_progress", "finished", "cancelled"].includes(status)) return;
  await supabase.from("americanos").update({ status }).eq("id", String(formData.get("id")));
  refresh();
}

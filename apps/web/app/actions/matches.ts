"use server";

import { localToUtc, timeToMinutes } from "@playnex/core";
import { externalMatchSchema, matchOptionsSchema, parseSetsForm } from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { bookingErrorKey } from "@/lib/booking";
import { formToObject, type FormState } from "@/lib/forms";
import { matchErrorKey } from "@/lib/matches";

const errorKey = (message: string | undefined) => matchErrorKey(message, bookingErrorKey);

function refresh() {
  revalidatePath("/[locale]/matches", "page");
  revalidatePath("/[locale]/matches/[id]", "page");
  revalidatePath("/[locale]/players/[id]", "page");
  revalidatePath("/[locale]/account/bookings", "page");
  revalidatePath("/[locale]/clubs/[slug]/book", "page");
}

async function goToMatch(id: string, query?: Record<string, string>) {
  const locale = await getLocale();
  return redirect({ href: { pathname: `/matches/${id}`, query }, locale });
}

/** Reserva una pista y la abre como partido (desde la confirmación de reserva). */
export async function createClubMatch(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const options = matchOptionsSchema.safeParse(raw);
  const minutes = Number(raw.minutes);
  if (!options.success) return { fields: ["levelMax"], values: raw };
  if (!raw.courtId || !raw.startsAt || !Number.isInteger(minutes)) return { error: "generic" };

  const { data, error } = await supabase.rpc("create_match", {
    p_starts_at: raw.startsAt,
    p_minutes: minutes,
    p_level_min: options.data.levelMin,
    p_level_max: options.data.levelMax,
    p_court_id: raw.courtId,
    p_competitive: options.data.competitive,
    p_note: options.data.note ?? null,
  });
  if (error) return { error: errorKey(error.message), values: raw };
  refresh();
  return goToMatch(data as string, { created: "1" });
}

/** Partido en un lugar que no está en PuntoLab. */
export async function createExternalMatch(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const base = externalMatchSchema.safeParse(raw);
  const options = matchOptionsSchema.safeParse(raw);
  const fields = [
    ...(base.success ? [] : base.error.issues.map((i) => String(i.path[0]))),
    ...(options.success ? [] : options.error.issues.map((i) => String(i.path[0]))),
  ];
  if (!base.success || !options.success) return { fields: [...new Set(fields)], values: raw };

  const startsAt = localToUtc(base.data.date, timeToMinutes(base.data.time), raw.timeZone || "Europe/Madrid");
  if (!startsAt) return { fields: ["time"], values: raw };

  const { data, error } = await supabase.rpc("create_match", {
    p_starts_at: startsAt.toISOString(),
    p_minutes: base.data.minutes,
    p_level_min: options.data.levelMin,
    p_level_max: options.data.levelMax,
    p_location_name: base.data.locationName,
    p_competitive: options.data.competitive,
    p_note: options.data.note ?? null,
  });
  if (error) return { error: errorKey(error.message), values: raw };
  refresh();
  return goToMatch(data as string, { created: "1" });
}

async function simple(fn: string, args: Record<string, unknown>, success?: string): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const { error } = await supabase.rpc(fn, args);
  if (error) return { error: errorKey(error.message) };
  refresh();
  return success ? { success } : {};
}

export async function joinMatch(_prev: FormState, formData: FormData): Promise<FormState> {
  return simple("join_match", { p_match_id: String(formData.get("id")), p_team: Number(formData.get("team")) }, "joined");
}

export async function leaveMatch(_prev: FormState, formData: FormData): Promise<FormState> {
  return simple("leave_match", { p_match_id: String(formData.get("id")) });
}

export async function cancelMatch(_prev: FormState, formData: FormData): Promise<FormState> {
  return simple("cancel_match", { p_match_id: String(formData.get("id")) });
}

export async function submitResult(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formToObject(formData);
  const sets = parseSetsForm(raw);
  if (!sets) return { error: "match.invalid_score", values: raw };
  const state = await simple("submit_match_result", { p_match_id: raw.id, p_sets: sets }, "resultSent");
  return state.error ? { ...state, values: raw } : state;
}

export async function confirmResult(_prev: FormState, formData: FormData): Promise<FormState> {
  return simple("confirm_match_result", { p_match_id: String(formData.get("id")) }, "resultConfirmed");
}

export async function disputeResult(_prev: FormState, formData: FormData): Promise<FormState> {
  return simple("dispute_match_result", { p_match_id: String(formData.get("id")) });
}

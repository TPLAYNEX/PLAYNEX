"use server";

import { localToUtc, timeToMinutes } from "@playnex/core";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { bookingErrorKey } from "@/lib/booking";
import { formToObject, type FormState } from "@/lib/forms";

function refresh() {
  revalidatePath("/[locale]/account/bookings", "page");
  revalidatePath("/[locale]/clubs/[slug]/book", "page");
  revalidatePath("/[locale]/club/[slug]/agenda", "page");
}

/** El jugador confirma una reserva. El precio y las reglas los valida la base de datos. */
export async function createBooking(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const minutes = Number(raw.minutes);
  if (!raw.courtId || !raw.startsAt || !Number.isInteger(minutes)) return { error: "generic" };

  const { error } = await supabase.rpc("create_booking", {
    p_court_id: raw.courtId,
    p_starts_at: raw.startsAt,
    p_minutes: minutes,
  });
  if (error) return { error: bookingErrorKey(error.message) };

  refresh();
  const locale = await getLocale();
  return redirect({ href: { pathname: "/account/bookings", query: { created: "1" } }, locale });
}

export async function cancelMyBooking(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.rpc("cancel_booking", { p_booking_id: String(formData.get("id")) });
  refresh();
}

/** Reserva o bloqueo desde la agenda del club. */
export async function createClubBooking(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const minutes = Number(raw.minutes);
  // La agenda envía fecha y hora locales del club: se convierten a UTC aquí.
  const startsAt =
    raw.date && raw.time && raw.timeZone ? localToUtc(raw.date, timeToMinutes(raw.time), raw.timeZone)?.toISOString() : undefined;
  if (!raw.courtId || !startsAt || !Number.isInteger(minutes)) return { fields: ["time"], values: raw };
  if (raw.kind === "booking" && !raw.customerName?.trim()) return { fields: ["customerName"], values: raw };

  const { error } = await supabase.rpc("create_club_booking", {
    p_court_id: raw.courtId,
    p_starts_at: startsAt,
    p_minutes: minutes,
    p_kind: raw.kind === "block" ? "block" : "booking",
    p_customer_name: raw.customerName ?? "",
    p_note: raw.note ?? "",
  });
  if (error) return { error: bookingErrorKey(error.message), values: raw };
  refresh();
  return { success: "added" };
}

export async function cancelClubBooking(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.rpc("cancel_booking", { p_booking_id: String(formData.get("id")) });
  refresh();
}

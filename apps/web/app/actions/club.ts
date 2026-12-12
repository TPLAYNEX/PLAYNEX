"use server";

import {
  closureSchema,
  courtSchema,
  fieldsWithErrors,
  memberInviteSchema,
  parseBookingSettings,
  parsePriceRule,
  parseWeeklyHours,
  venueSchema,
} from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import { formToObject, keepValues, type FormState } from "@/lib/forms";

type DbError = { code?: string } | null;

function dbError(error: DbError, values?: Record<string, string>): FormState {
  if (error?.code === "42501") return { error: "forbidden", values };
  if (error?.code === "23505") return { error: "duplicate", values };
  return { error: "generic", values };
}

function refresh() {
  revalidatePath("/[locale]/club/[slug]", "layout");
  revalidatePath("/[locale]/clubs/[slug]", "page");
}

async function session() {
  const { supabase, user } = await getUser();
  return user ? supabase : null;
}

// Sede ------------------------------------------------------------------------

export async function saveVenue(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await session();
  if (!supabase) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = venueSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const v = parsed.data;
  const { data, error } = await supabase
    .from("venues")
    .update({
      name: v.name,
      address_line: v.addressLine ?? null,
      city: v.city,
      postal_code: v.postalCode ?? null,
      phone: v.phone ?? null,
    })
    .eq("id", raw.venueId ?? "")
    .select("id");
  if (error) return dbError(error, keepValues(raw));
  if (!data?.length) return { error: "forbidden" };
  refresh();
  return { success: "saved" };
}

export async function saveOpeningHours(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await session();
  if (!supabase) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const venueId = raw.venueId ?? "";
  const { hours, invalid } = parseWeeklyHours(raw);
  if (invalid.length) return { fields: invalid.map((d) => `day${d}`), values: raw };

  const { error: delError } = await supabase.from("venue_opening_hours").delete().eq("venue_id", venueId);
  if (delError) return dbError(delError, raw);
  if (hours.length) {
    const { error } = await supabase.from("venue_opening_hours").insert(
      hours.map((h) => ({ venue_id: venueId, organization_id: raw.organizationId, weekday: h.weekday, opens_at: h.opensAt, closes_at: h.closesAt })),
    );
    if (error) return dbError(error, raw);
  }
  refresh();
  return { success: "saved" };
}

export async function addClosure(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await session();
  if (!supabase) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = closureSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: raw };
  const { error } = await supabase.from("venue_closures").insert({
    venue_id: raw.venueId,
    organization_id: raw.organizationId,
    starts_on: parsed.data.startsOn,
    ends_on: parsed.data.endsOn,
    reason: parsed.data.reason ?? null,
  });
  if (error) return dbError(error, raw);
  refresh();
  return { success: "added" };
}

export async function deleteClosure(formData: FormData): Promise<void> {
  const supabase = await session();
  if (!supabase) return;
  await supabase.from("venue_closures").delete().eq("id", String(formData.get("id")));
  refresh();
}

// Pistas ----------------------------------------------------------------------

export async function addCourt(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await session();
  if (!supabase) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = courtSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };

  const [{ data: sport }, { count }] = await Promise.all([
    supabase.from("sports").select("id").eq("code", "padel").single(),
    supabase.from("courts").select("id", { count: "exact", head: true }).eq("venue_id", raw.venueId ?? ""),
  ]);
  if (!sport) return { error: "generic" };

  const c = parsed.data;
  const { error } = await supabase.from("courts").insert({
    venue_id: raw.venueId,
    organization_id: raw.organizationId,
    sport_id: sport.id,
    name: c.name,
    court_type: c.courtType,
    is_panoramic: c.isPanoramic,
    has_lighting: c.hasLighting,
    sort_order: count ?? 0,
  });
  if (error) return dbError(error, keepValues(raw));
  refresh();
  return { success: "added" };
}

export async function toggleCourt(formData: FormData): Promise<void> {
  const supabase = await session();
  if (!supabase) return;
  await supabase
    .from("courts")
    .update({ is_active: formData.get("active") === "true" })
    .eq("id", String(formData.get("id")));
  refresh();
}

export async function deleteCourt(formData: FormData): Promise<void> {
  const supabase = await session();
  if (!supabase) return;
  await supabase.from("courts").delete().eq("id", String(formData.get("id")));
  refresh();
}

// Tarifas ---------------------------------------------------------------------

export async function addPriceRule(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await session();
  if (!supabase) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = parsePriceRule(raw);
  if (!parsed.ok) return { fields: parsed.fields, values: raw };
  const r = parsed.rule;
  const { error } = await supabase.from("price_rules").insert({
    organization_id: raw.organizationId,
    court_id: r.courtId,
    name: r.name,
    weekdays: r.weekdays,
    starts_at: r.startsAt,
    ends_at: r.endsAt,
    price_per_hour_cents: r.price,
    customer_type: r.customerType,
  });
  if (error) return dbError(error, raw);
  refresh();
  return { success: "added" };
}

export async function deletePriceRule(formData: FormData): Promise<void> {
  const supabase = await session();
  if (!supabase) return;
  await supabase.from("price_rules").delete().eq("id", String(formData.get("id")));
  refresh();
}

// Ajustes de reserva ----------------------------------------------------------

export async function saveBookingSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await session();
  if (!supabase) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = parseBookingSettings(raw);
  if (!parsed.ok) return { fields: parsed.fields, values: raw };
  const s = parsed.settings;
  const { data, error } = await supabase
    .from("booking_settings")
    .update({
      durations: s.durations,
      slot_step_minutes: s.slotStepMinutes,
      min_advance_minutes: s.minAdvanceMinutes,
      max_advance_days: s.maxAdvanceDays,
      free_cancel_hours: s.freeCancelHours,
      late_cancel_refund_percent: s.lateCancelRefundPercent,
    })
    .eq("organization_id", raw.organizationId ?? "")
    .select("organization_id");
  if (error) return dbError(error, raw);
  if (!data?.length) return { error: "forbidden" };
  refresh();
  return { success: "saved" };
}

// Equipo ----------------------------------------------------------------------

export async function inviteMember(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await session();
  if (!supabase) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = memberInviteSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: raw };
  const { data, error } = await supabase.rpc("add_organization_member", {
    p_organization_id: raw.organizationId,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  });
  if (error) return dbError(error, raw);
  if (data === "not_found") return { error: "memberNotFound", values: raw };
  if (data === "forbidden") return { error: "forbidden" };
  refresh();
  return { success: "memberAdded" };
}

export async function removeMember(formData: FormData): Promise<void> {
  const supabase = await session();
  if (!supabase) return;
  await supabase
    .from("organization_members")
    .delete()
    .eq("organization_id", String(formData.get("organizationId")))
    .eq("user_id", String(formData.get("userId")));
  refresh();
}

/** Franja de disponibilidad de una pista (los jugadores solo reservan dentro). */
export async function addCourtWindow(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const courtId = String(formData.get("courtId") ?? "");
  const weekdays = formData.getAll("weekday").map(Number).filter((d) => d >= 1 && d <= 7);
  const opens = String(formData.get("opensAt") ?? "");
  const closes = String(formData.get("closesAt") ?? "");
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!weekdays.length) return { fields: ["weekday"] };
  if (!time.test(opens) || !time.test(closes) || closes <= opens) return { fields: ["closesAt"] };
  const { error } = await supabase
    .from("court_availability")
    .insert(weekdays.map((weekday) => ({ court_id: courtId, weekday, opens_at: opens, closes_at: closes })));
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic" };
  revalidatePath("/[locale]/club/[slug]", "layout");
  return { success: "saved" };
}

export async function deleteCourtWindow(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("court_availability").delete().eq("id", String(formData.get("id")));
  revalidatePath("/[locale]/club/[slug]", "layout");
}

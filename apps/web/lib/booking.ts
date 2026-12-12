import "server-only";
import {
  addDays,
  computePriceCents,
  freeSlots,
  generateSlots,
  localToUtc,
  todayIn,
  type PriceRule,
} from "@playnex/core";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type BookingClub = Awaited<ReturnType<typeof loadBookingClub>>;

/** Todo lo necesario para mostrar la disponibilidad de un club verificado. */
export async function loadBookingClub(supabase: Supabase, slug: string) {
  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, slug, currency, time_zone")
    .eq("slug", slug)
    .eq("status", "active")
    .maybeSingle();
  if (!org) return null;

  const [{ data: settings }, { data: venue }, { data: courts }, { data: rules }] = await Promise.all([
    supabase
      .from("booking_settings")
      .select("durations, slot_step_minutes, min_advance_minutes, max_advance_days, free_cancel_hours, late_cancel_refund_percent")
      .eq("organization_id", org.id)
      .single(),
    supabase.from("venues").select("id, name, city, address_line").eq("organization_id", org.id).order("created_at").limit(1).maybeSingle(),
    supabase
      .from("courts")
      .select("id, name, court_type, is_panoramic, sport_id")
      .eq("organization_id", org.id)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    supabase
      .from("price_rules")
      .select("id, court_id, weekdays, starts_at, ends_at, price_per_hour_cents, customer_type, valid_from, valid_to, priority")
      .eq("organization_id", org.id),
  ]);
  if (!settings || !venue) return null;

  const [{ data: hours }, { data: closures }, { data: windows }] = await Promise.all([
    supabase.from("venue_opening_hours").select("weekday, opens_at, closes_at").eq("venue_id", venue.id),
    supabase.from("venue_closures").select("starts_on, ends_on").eq("venue_id", venue.id),
    supabase.from("court_availability").select("court_id, weekday, opens_at, closes_at").eq("organization_id", org.id),
  ]);

  const priceRules: PriceRule[] = (rules ?? []).map((r) => ({
    id: r.id,
    courtId: r.court_id,
    weekdays: r.weekdays,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    pricePerHourCents: r.price_per_hour_cents,
    customerType: r.customer_type,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    priority: r.priority,
  }));

  return {
    org: org as { id: string; name: string; slug: string; currency: string; time_zone: string },
    venue,
    settings: settings as {
      durations: number[];
      slot_step_minutes: number;
      min_advance_minutes: number;
      max_advance_days: number | null;
      free_cancel_hours: number;
      late_cancel_refund_percent: number;
    },
    courts: (courts ?? []) as { id: string; name: string; court_type: string; is_panoramic: boolean; sport_id: string }[],
    priceRules,
    openingHours: (hours ?? []).map((h) => ({ weekday: h.weekday, opensAt: h.opens_at, closesAt: h.closes_at })),
    closures: (closures ?? []).map((c) => ({ startsOn: c.starts_on, endsOn: c.ends_on })),
    /** Franjas publicadas por pista (si una pista no tiene, vale el horario de la sede). */
    courtWindows: (windows ?? []) as { court_id: string; weekday: number; opens_at: string; closes_at: string }[],
  };
}

/** Días que se pueden elegir (hoy + antelación máxima, como mucho 14; sin antelación máxima, 14). */
export function bookableDates(club: NonNullable<BookingClub>, now = new Date()): string[] {
  const today = todayIn(club.org.time_zone, now);
  const days = Math.min(club.settings.max_advance_days ?? 14, 14);
  return Array.from({ length: days + 1 }, (_, i) => addDays(today, i));
}

/** Franjas libres de cada pista para un día y una duración, con su precio. */
export async function dayAvailability(
  supabase: Supabase,
  club: NonNullable<BookingClub>,
  date: string,
  duration: number,
  now = new Date(),
) {
  const tz = club.org.time_zone;
  const from = localToUtc(date, 0, tz) ?? new Date(`${date}T00:00:00Z`);
  const to = localToUtc(addDays(date, 1), 0, tz) ?? new Date(from.getTime() + 86400000);
  const { data: busy } = await supabase.rpc("get_court_availability", {
    p_org: club.org.id,
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });

  const slots = generateSlots({
    date,
    timeZone: tz,
    openingHours: club.openingHours,
    closures: club.closures,
    stepMinutes: club.settings.slot_step_minutes,
    durations: club.settings.durations,
  });
  const earliest = new Date(now.getTime() + club.settings.min_advance_minutes * 60000);
  const latest = new Date(now.getTime() + (club.settings.max_advance_days ?? 365) * 86400000);

  return club.courts.map((court) => {
    const courtBusy = ((busy ?? []) as { court_id: string; starts_at: string; ends_at: string }[])
      .filter((b) => b.court_id === court.id)
      .map((b) => ({ startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at) }));
    // Si el club ha publicado franjas para esta pista, solo valen las que caen dentro
    const wd = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
    const mine = club.courtWindows.filter((w) => w.court_id === court.id);
    const today = mine.filter((w) => w.weekday === wd);
    const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
    const fits = (start: string) =>
      !mine.length || today.some((w) => toMin(start) >= toMin(w.opens_at) && toMin(start) + duration <= toMin(w.closes_at));
    const free = freeSlots(slots, courtBusy, duration, earliest)
      .filter((s) => s.startsAt <= latest)
      .filter((s) => fits(s.start))
      .map((s) => ({
        start: s.start,
        startsAt: s.startsAt.toISOString(),
        priceCents: computePriceCents(club.priceRules, { courtId: court.id, date, start: s.start, durationMinutes: duration }),
      }))
      .filter((s) => s.priceCents !== null);
    return { court, slots: free };
  });
}

/** Errores de las funciones de reserva → claves de traducción (Errors.booking.*). */
export function bookingErrorKey(message: string | undefined): string {
  if (message?.includes("account_suspended")) return "accountSuspended";
  const known = [
    "slot_taken",
    "outside_hours",
    "club_closed",
    "invalid_duration",
    "invalid_start",
    "too_soon",
    "too_far",
    "no_price",
    "too_many_bookings",
    "court_unavailable",
    "forbidden",
    "already_cancelled",
    "already_started",
    "not_authenticated",
  ];
  const hit = known.find((k) => message?.includes(k));
  return hit ? `booking.${hit}` : "generic";
}

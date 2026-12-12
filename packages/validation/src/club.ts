import { parseMoneyToCents } from "@playnex/core";
import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? undefined : v))
    .optional();

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/);

export const venueSchema = z.object({
  name: z.string().trim().min(2).max(120),
  addressLine: optionalText(200),
  city: z.string().trim().min(2).max(80),
  postalCode: optionalText(20),
  phone: optionalText(30),
});

export const courtSchema = z.object({
  name: z.string().trim().min(1).max(60),
  courtType: z.enum(["indoor", "outdoor", "covered"]),
  isPanoramic: z.preprocess((v) => v === "on", z.boolean()),
  hasLighting: z.preprocess((v) => v === "on", z.boolean()),
});

/** Horario semanal enviado como day1_open, day1_close, day1_closed … day7_*. */
export function parseWeeklyHours(form: Record<string, string>) {
  const hours: { weekday: number; opensAt: string; closesAt: string }[] = [];
  const invalid: number[] = [];
  for (let day = 1; day <= 7; day++) {
    if (form[`day${day}_closed`] === "on") continue;
    const opens = form[`day${day}_open`] ?? "";
    const closes = form[`day${day}_close`] ?? "";
    if (!time.safeParse(opens).success || !time.safeParse(closes).success || closes <= opens) {
      invalid.push(day);
      continue;
    }
    hours.push({ weekday: day, opensAt: opens, closesAt: closes });
  }
  return { hours, invalid };
}

export const closureSchema = z
  .object({
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    reason: optionalText(120),
  })
  .refine((c) => c.endsOn >= c.startsOn, { path: ["endsOn"], message: "order" });

export function parsePriceRule(form: Record<string, string>) {
  const weekdays = [1, 2, 3, 4, 5, 6, 7].filter((d) => form[`wd${d}`] === "on");
  const schema = z
    .object({
      name: z.string().trim().min(1).max(60),
      startsAt: time,
      endsAt: time,
      price: z.string().transform((v, ctx) => {
        const cents = parseMoneyToCents(v);
        if (cents === null) {
          ctx.addIssue({ code: "custom", message: "price" });
          return z.NEVER;
        }
        return cents;
      }),
      courtId: z.string().transform((v) => (v === "" || v === "all" ? null : v)),
      customerType: z.enum(["general", "member"]),
    });
  const parsed = schema.safeParse(form);
  const fields = parsed.success ? [] : [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
  // Se comprueba aparte para avisar de todos los errores a la vez.
  const startsAt = form.startsAt ?? "";
  const endsAt = form.endsAt ?? "";
  if (!fields.includes("endsAt") && !fields.includes("startsAt") && endsAt <= startsAt) fields.push("endsAt");
  if (weekdays.length === 0) fields.push("weekdays");
  if (!parsed.success || fields.length > 0) {
    return { ok: false as const, fields };
  }
  return { ok: true as const, rule: { ...parsed.data, weekdays } };
}

export const BOOKING_DURATIONS = [30, 45, 60, 75, 90, 105, 120, 150, 180] as const;

export function parseBookingSettings(form: Record<string, string>) {
  const durations = BOOKING_DURATIONS.filter((d) => form[`dur${d}`] === "on");
  const schema = z.object({
    slotStepMinutes: z.coerce.number().int().refine((n) => [15, 30, 60].includes(n)),
    maxAdvanceDays: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().int().min(1).max(365).nullable()),
    minAdvanceMinutes: z.coerce.number().int().min(0).max(10080),
    freeCancelHours: z.coerce.number().int().min(0).max(168),
    lateCancelRefundPercent: z.coerce.number().int().min(0).max(100),
  });
  const parsed = schema.safeParse(form);
  if (!parsed.success || durations.length === 0) {
    const fields = parsed.success ? [] : [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    if (durations.length === 0) fields.push("durations");
    return { ok: false as const, fields };
  }
  return { ok: true as const, settings: { ...parsed.data, durations: [...durations] } };
}

export const memberInviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum(["owner", "manager", "staff", "coach", "referee"]),
});

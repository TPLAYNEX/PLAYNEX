import { describe, expect, it } from "vitest";
import { parseBookingSettings, parsePriceRule, parseWeeklyHours } from "./club";
import { slugSchema } from "./organization";

describe("horario semanal", () => {
  it("lee los días abiertos, ignora los cerrados y detecta errores", () => {
    const { hours, invalid } = parseWeeklyHours({
      day1_open: "09:00",
      day1_close: "23:00",
      day2_open: "09:00",
      day2_close: "24:00",
      day3_closed: "on",
      day4_open: "22:00",
      day4_close: "10:00",
    });
    expect(hours).toEqual([
      { weekday: 1, opensAt: "09:00", closesAt: "23:00" },
      { weekday: 2, opensAt: "09:00", closesAt: "24:00" },
    ]);
    expect(invalid).toEqual([4, 5, 6, 7]);
  });
});

describe("tarifas", () => {
  const base = { name: "Hora punta", startsAt: "17:00", endsAt: "23:00", price: "24,50", courtId: "all", customerType: "general", wd1: "on", wd5: "on" };

  it("convierte el precio a céntimos y los días a números", () => {
    const r = parsePriceRule(base);
    expect(r.ok && r.rule).toMatchObject({ price: 2450, weekdays: [1, 5], courtId: null });
  });

  it("exige al menos un día, horas en orden y precio válido", () => {
    const r = parsePriceRule({ ...base, wd1: "", wd5: "", endsAt: "10:00", price: "mucho" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fields.sort()).toEqual(["endsAt", "price", "weekdays"].sort());
  });
});

describe("ajustes de reserva", () => {
  it("valida duraciones y límites", () => {
    const ok = parseBookingSettings({ dur60: "on", dur90: "on", slotStepMinutes: "30", maxAdvanceDays: "14", minAdvanceMinutes: "0", freeCancelHours: "24", lateCancelRefundPercent: "0" });
    expect(ok.ok && ok.settings.durations).toEqual([60, 90]);
    const noMax = parseBookingSettings({ dur60: "on", slotStepMinutes: "30", maxAdvanceDays: "", minAdvanceMinutes: "0", freeCancelHours: "24", lateCancelRefundPercent: "0" });
    expect(noMax.ok && noMax.settings.maxAdvanceDays).toBe(null);
    const bad = parseBookingSettings({ slotStepMinutes: "7", maxAdvanceDays: "14", minAdvanceMinutes: "0", freeCancelHours: "24", lateCancelRefundPercent: "150" });
    expect(bad.ok).toBe(false);
  });
});

describe("direcciones de club", () => {
  it("no permite direcciones reservadas por la web", () => {
    expect(slugSchema.safeParse("new").success).toBe(false);
    expect(slugSchema.safeParse("club-padel-guadix").success).toBe(true);
  });
});

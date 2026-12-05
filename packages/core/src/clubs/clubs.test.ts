import { describe, expect, it } from "vitest";
import { computePriceCents, findPriceRule, formatMoney, parseMoneyToCents, priceRange, type PriceRule } from "./pricing";
import { generateSlots } from "./slots";
import { isoWeekday, localToUtc, timeToMinutes, utcToLocal } from "./time";

const MADRID = "Europe/Madrid";

describe("horas locales y UTC", () => {
  it("día ISO de la semana", () => {
    expect(isoWeekday("2026-12-07")).toBe(1); // lunes
    expect(isoWeekday("2026-12-06")).toBe(7); // domingo
  });

  it("invierno en Madrid es UTC+1 y verano UTC+2", () => {
    expect(localToUtc("2026-12-07", timeToMinutes("10:00"), MADRID)!.toISOString()).toBe("2026-12-07T09:00:00.000Z");
    expect(localToUtc("2026-07-07", timeToMinutes("10:00"), MADRID)!.toISOString()).toBe("2026-07-07T08:00:00.000Z");
  });

  it("la hora que no existe por el cambio de primavera devuelve null", () => {
    expect(localToUtc("2026-03-29", timeToMinutes("02:30"), MADRID)).toBeNull();
    expect(localToUtc("2026-03-29", timeToMinutes("03:30"), MADRID)!.toISOString()).toBe("2026-03-29T01:30:00.000Z");
  });

  it("ida y vuelta UTC → local", () => {
    expect(utcToLocal(new Date("2026-12-07T22:30:00Z"), MADRID)).toEqual({ date: "2026-12-07", minutes: 23 * 60 + 30 });
    expect(utcToLocal(new Date("2026-12-07T09:00:00Z"), "America/Mexico_City")).toEqual({ date: "2026-12-07", minutes: 180 });
  });
});

describe("franjas de un día", () => {
  const openingHours = [{ weekday: 1, opensAt: "09:00", closesAt: "13:00" }];

  it("genera inicios cada 30 min con las duraciones que caben", () => {
    const slots = generateSlots({ date: "2026-12-07", timeZone: MADRID, openingHours, stepMinutes: 30, durations: [60, 90, 120] });
    expect(slots[0]).toMatchObject({ start: "09:00", durations: [60, 90, 120] });
    expect(slots.at(-1)).toMatchObject({ start: "12:00", durations: [60] });
    expect(slots.find((s) => s.start === "11:30")!.durations).toEqual([60, 90]);
    expect(slots).toHaveLength(7);
  });

  it("los días sin horario o de cierre no tienen franjas", () => {
    expect(generateSlots({ date: "2026-12-08", timeZone: MADRID, openingHours, stepMinutes: 30, durations: [60] })).toEqual([]);
    expect(
      generateSlots({
        date: "2026-12-07",
        timeZone: MADRID,
        openingHours,
        closures: [{ startsOn: "2026-12-07", endsOn: "2026-12-07" }],
        stepMinutes: 30,
        durations: [60],
      }),
    ).toEqual([]);
  });

  it("abrir hasta medianoche (24:00) permite la última franja de 23:00", () => {
    const slots = generateSlots({
      date: "2026-12-07",
      timeZone: MADRID,
      openingHours: [{ weekday: 1, opensAt: "22:00", closesAt: "24:00" }],
      stepMinutes: 60,
      durations: [60],
    });
    expect(slots.map((s) => s.start)).toEqual(["22:00", "23:00"]);
  });

  it("el domingo del cambio de hora salta la franja inexistente", () => {
    const slots = generateSlots({
      date: "2026-03-29",
      timeZone: MADRID,
      openingHours: [{ weekday: 7, opensAt: "01:00", closesAt: "05:00" }],
      stepMinutes: 60,
      durations: [60],
    });
    expect(slots.map((s) => s.start)).toEqual(["01:00", "03:00", "04:00"]);
  });
});

describe("precios", () => {
  const rules: PriceRule[] = [
    { id: "valle", courtId: null, weekdays: [1, 2, 3, 4, 5], startsAt: "09:00", endsAt: "17:00", pricePerHourCents: 1600, customerType: "general" },
    { id: "punta", courtId: null, weekdays: [1, 2, 3, 4, 5], startsAt: "17:00", endsAt: "24:00", pricePerHourCents: 2400, customerType: "general" },
    { id: "finde", courtId: null, weekdays: [6, 7], startsAt: "09:00", endsAt: "24:00", pricePerHourCents: 2000, customerType: "general" },
    { id: "panoramica", courtId: "p1", weekdays: [1, 2, 3, 4, 5], startsAt: "17:00", endsAt: "24:00", pricePerHourCents: 2800, customerType: "general" },
    { id: "socios", courtId: null, weekdays: [1, 2, 3, 4, 5, 6, 7], startsAt: "09:00", endsAt: "24:00", pricePerHourCents: 1200, customerType: "member" },
    { id: "navidad", courtId: null, weekdays: [1, 2, 3, 4, 5, 6, 7], startsAt: "09:00", endsAt: "24:00", pricePerHourCents: 1000, customerType: "general", validFrom: "2026-12-24", validTo: "2026-12-26", priority: 1 },
  ];

  it("aplica la tarifa de la franja y prorratea la duración", () => {
    expect(computePriceCents(rules, { courtId: "p2", date: "2026-12-07", start: "10:00", durationMinutes: 90 })).toBe(2400);
    expect(computePriceCents(rules, { courtId: "p2", date: "2026-12-07", start: "18:00", durationMinutes: 90 })).toBe(3600);
  });

  it("la tarifa de una pista concreta gana a la general", () => {
    expect(findPriceRule(rules, { courtId: "p1", date: "2026-12-07", start: "18:00", durationMinutes: 60 })!.id).toBe("panoramica");
  });

  it("los socios pagan su tarifa; el resto no la ve", () => {
    expect(findPriceRule(rules, { courtId: "p2", date: "2026-12-12", start: "10:00", durationMinutes: 60, customerType: "member" })!.id).toBe("socios");
    expect(findPriceRule(rules, { courtId: "p2", date: "2026-12-12", start: "10:00", durationMinutes: 60 })!.id).toBe("finde");
  });

  it("una promoción con fechas y prioridad gana en su periodo", () => {
    expect(findPriceRule(rules, { courtId: "p2", date: "2026-12-25", start: "10:00", durationMinutes: 60 })!.id).toBe("navidad");
    expect(findPriceRule(rules, { courtId: "p2", date: "2026-12-27", start: "10:00", durationMinutes: 60 })!.id).toBe("finde");
  });

  it("sin tarifa para esa hora no hay precio", () => {
    expect(computePriceCents(rules, { courtId: "p2", date: "2026-12-07", start: "07:00", durationMinutes: 60 })).toBeNull();
  });

  it("rango de precios público (sin tarifas de socio)", () => {
    expect(priceRange(rules)).toEqual({ min: 1000, max: 2800 });
  });

  it("formato y lectura de importes", () => {
    expect(formatMoney(2000, "EUR", "es-ES").replace(/\s/g, " ")).toBe("20,00 €");
    expect(parseMoneyToCents("20")).toBe(2000);
    expect(parseMoneyToCents("19,5")).toBe(1950);
    expect(parseMoneyToCents("19.99 €")).toBe(1999);
    expect(parseMoneyToCents("-3")).toBeNull();
    expect(parseMoneyToCents("abc")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { cancellationTerms, freeSlots } from "./availability";
import { generateSlots } from "./slots";

const slots = generateSlots({
  date: "2026-12-07",
  timeZone: "Europe/Madrid",
  openingHours: [{ weekday: 1, opensAt: "09:00", closesAt: "13:00" }],
  stepMinutes: 30,
  durations: [60, 90],
});
const at = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00+01:00`);

describe("franjas libres", () => {
  it("quita las que se solapan con reservas", () => {
    const busy = [{ startsAt: at("10:00"), endsAt: at("11:30") }];
    const free = freeSlots(slots, busy, 60, at("00:00")).map((s) => s.start);
    expect(free).toEqual(["09:00", "11:30", "12:00"]);
  });

  it("una reserva que termina justo cuando empieza otra no se solapa", () => {
    const busy = [{ startsAt: at("09:00"), endsAt: at("10:00") }];
    expect(freeSlots(slots, busy, 60, at("00:00")).map((s) => s.start)[0]).toBe("10:00");
  });

  it("respeta la antelación mínima y la duración", () => {
    expect(freeSlots(slots, [], 90, at("11:00")).map((s) => s.start)).toEqual(["11:00", "11:30"]);
  });
});

describe("cancelación", () => {
  it("gratuita antes del plazo; después, el porcentaje del club", () => {
    const start = at("20:00");
    expect(cancellationTerms(start, 24, 0, at("10:00")).refundPercent).toBe(0);
    expect(cancellationTerms(start, 6, 0, at("10:00"))).toMatchObject({ late: false, refundPercent: 100, canCancel: true });
    expect(cancellationTerms(start, 24, 50, at("21:00"))).toMatchObject({ canCancel: false });
  });
});

import type { Slot } from "./slots";

export type Interval = { startsAt: Date; endsAt: Date };

export function overlaps(a: Interval, b: Interval): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/**
 * Franjas libres para una duración: caben antes del cierre, empiezan después
 * de `earliest` (antelación mínima) y no se solapan con nada ocupado.
 */
export function freeSlots(slots: Slot[], busy: Interval[], durationMinutes: number, earliest: Date): Slot[] {
  return slots.filter((slot) => {
    if (!slot.durations.includes(durationMinutes)) return false;
    if (slot.startsAt < earliest) return false;
    const candidate = { startsAt: slot.startsAt, endsAt: new Date(slot.startsAt.getTime() + durationMinutes * 60000) };
    return !busy.some((b) => overlaps(candidate, b));
  });
}

/** Política de cancelación aplicable ahora mismo a una reserva. */
export function cancellationTerms(
  startsAt: Date,
  freeCancelHours: number,
  lateRefundPercent: number,
  now: Date = new Date(),
): { canCancel: boolean; late: boolean; refundPercent: number; freeUntil: Date } {
  const freeUntil = new Date(startsAt.getTime() - freeCancelHours * 3600000);
  const late = now > freeUntil;
  return { canCancel: now < startsAt, late, refundPercent: late ? lateRefundPercent : 100, freeUntil };
}

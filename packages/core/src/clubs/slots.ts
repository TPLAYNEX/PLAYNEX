import { isoWeekday, localToUtc, minutesToTime, timeToMinutes } from "./time";

export type OpeningHours = { weekday: number; opensAt: string; closesAt: string };
export type Closure = { startsOn: string; endsOn: string };

export type Slot = {
  /** Hora local de inicio "HH:MM" */
  start: string;
  /** Instante de inicio en UTC */
  startsAt: Date;
  /** Duraciones (min) que caben antes del cierre */
  durations: number[];
};

export type SlotInput = {
  date: string;
  timeZone: string;
  openingHours: OpeningHours[];
  closures?: Closure[];
  stepMinutes: number;
  durations: number[];
};

export function isClosedOn(date: string, closures: Closure[] = []): boolean {
  return closures.some((c) => c.startsOn <= date && date <= c.endsOn);
}

/**
 * Franjas en las que se puede empezar a jugar un día concreto, según el
 * horario del club. (Las reservas ya hechas se descuentan en la fase 4.)
 */
export function generateSlots(input: SlotInput): Slot[] {
  const { date, timeZone, stepMinutes, closures } = input;
  if (isClosedOn(date, closures)) return [];
  const hours = input.openingHours.find((h) => h.weekday === isoWeekday(date));
  if (!hours) return [];

  const open = timeToMinutes(hours.opensAt);
  const close = timeToMinutes(hours.closesAt);
  const durations = [...input.durations].sort((a, b) => a - b);
  const shortest = durations[0];
  if (shortest === undefined || stepMinutes <= 0) return [];

  const slots: Slot[] = [];
  for (let start = open; start + shortest <= close; start += stepMinutes) {
    const startsAt = localToUtc(date, start, timeZone);
    if (!startsAt) continue;
    // El fin se mide en hora local de reloj: el día del cambio de hora, una
    // franja de 01:00 a 02:00 termina realmente a las 03:00 (es lo que ve el club).
    const fits = durations.filter((d) => start + d <= close);
    if (fits.length > 0) slots.push({ start: minutesToTime(start), startsAt, durations: fits });
  }
  return slots;
}

/** Horario semanal ordenado de lunes a domingo, con los días cerrados como null. */
export function weeklySchedule(openingHours: OpeningHours[]): (OpeningHours | null)[] {
  return [1, 2, 3, 4, 5, 6, 7].map((day) => openingHours.find((h) => h.weekday === day) ?? null);
}

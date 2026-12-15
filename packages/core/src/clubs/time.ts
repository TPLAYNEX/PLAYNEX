/**
 * Fechas y horas en la zona horaria de cada club, sin librerías externas.
 * Regla de PuntoLab: en base de datos todo va en UTC; la interfaz muestra la
 * hora local del club.
 */

/** "YYYY-MM-DD" → día ISO de la semana (1 = lunes … 7 = domingo). */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDay();
  return day === 0 ? 7 : day;
}

/** "HH:MM" o "HH:MM:SS" → minutos desde medianoche ("24:00" → 1440). */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m ?? 0);
}

/** Minutos desde medianoche → "HH:MM" (1440 → "24:00"). */
export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Suma días a una fecha "YYYY-MM-DD". */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Desfase (minutos) de una zona horaria respecto a UTC en un instante dado. */
export function timeZoneOffsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/**
 * Hora local de un club → instante UTC. Devuelve null si esa hora no existe
 * (el salto de la primavera, p. ej. 02:30 del último domingo de marzo en España).
 */
export function localToUtc(date: string, minutes: number, timeZone: string): Date | null {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const naive = Date.UTC(y, mo - 1, d, 0, minutes);
  let guess = naive - timeZoneOffsetMinutes(timeZone, new Date(naive)) * 60000;
  guess = naive - timeZoneOffsetMinutes(timeZone, new Date(guess)) * 60000;
  const result = new Date(guess);
  // Comprobación de ida y vuelta: si no coincide, la hora local no existe.
  const back = utcToLocal(result, timeZone);
  if (back.date !== date || back.minutes !== minutes % 1440) {
    if (minutes === 1440 && back.minutes === 0 && back.date === addDays(date, 1)) return result;
    return null;
  }
  return result;
}

/** Instante UTC → fecha y minutos locales del club. */
export function utcToLocal(at: Date, timeZone: string): { date: string; minutes: number } {
  const local = new Date(at.getTime() + timeZoneOffsetMinutes(timeZone, at) * 60000);
  return {
    date: local.toISOString().slice(0, 10),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}

/** Fecha de hoy en la zona horaria del club. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return utcToLocal(now, timeZone).date;
}

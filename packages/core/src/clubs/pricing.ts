import { isoWeekday, timeToMinutes } from "./time";

export type CustomerType = "general" | "member";

export type PriceRule = {
  id: string;
  courtId: string | null;
  weekdays: number[];
  startsAt: string;
  endsAt: string;
  pricePerHourCents: number;
  customerType: CustomerType;
  validFrom?: string | null;
  validTo?: string | null;
  priority?: number;
};

export type PriceQuery = {
  courtId: string;
  date: string;
  start: string;
  durationMinutes: number;
  customerType?: CustomerType;
};

/**
 * Tarifa que se aplica a una reserva: la que cubre la hora de inicio, el día y
 * la fecha. Si hay varias, gana (en este orden) la de mayor prioridad, la de
 * socio para socios, la específica de esa pista frente a la general.
 */
export function findPriceRule(rules: PriceRule[], q: PriceQuery): PriceRule | null {
  const weekday = isoWeekday(q.date);
  const start = timeToMinutes(q.start);
  const customer = q.customerType ?? "general";

  const candidates = rules.filter((r) => {
    if (r.courtId !== null && r.courtId !== q.courtId) return false;
    if (!r.weekdays.includes(weekday)) return false;
    if (start < timeToMinutes(r.startsAt) || start >= timeToMinutes(r.endsAt)) return false;
    if (r.validFrom && q.date < r.validFrom) return false;
    if (r.validTo && q.date > r.validTo) return false;
    if (r.customerType === "member" && customer !== "member") return false;
    return true;
  });

  const score = (r: PriceRule) =>
    (r.priority ?? 0) * 100 + (r.customerType === customer ? 10 : 0) + (r.courtId !== null ? 1 : 0);

  return candidates.sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Precio en céntimos de una reserva, o null si ninguna tarifa la cubre. */
export function computePriceCents(rules: PriceRule[], q: PriceQuery): number | null {
  const rule = findPriceRule(rules, q);
  if (!rule) return null;
  return Math.round((rule.pricePerHourCents * q.durationMinutes) / 60);
}

/** Precio por hora más bajo y más alto de un club (para su ficha pública). */
export function priceRange(rules: PriceRule[]): { min: number; max: number } | null {
  const general = rules.filter((r) => r.customerType === "general");
  const list = (general.length ? general : rules).map((r) => r.pricePerHourCents);
  if (list.length === 0) return null;
  return { min: Math.min(...list), max: Math.max(...list) };
}

/** Importe en céntimos → texto con la moneda del club ("20,00 €"). */
export function formatMoney(cents: number, currency: string, locale = "es-ES"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
}

/** Texto escrito por el club ("20", "20,5", "20.50") → céntimos, o null. */
export function parseMoneyToCents(input: string): number | null {
  const clean = input.trim().replace(/\s|€|\$|£/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

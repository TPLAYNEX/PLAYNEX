/**
 * Pagos online (fase 5). Preparados y desactivados: todo funciona con «pago
 * en el club» hasta que el propietario active Stripe (ver docs/PAGOS.md).
 * Aquí está la aritmética del dinero, siempre en céntimos.
 */

/** Comisión de la plataforma: puntos básicos (100 = 1 %) más un fijo, nunca mayor que el importe. */
export function platformFeeCents(amountCents: number, basisPoints: number, fixedCents = 0): number {
  if (amountCents <= 0) return 0;
  const fee = Math.round((amountCents * basisPoints) / 10000) + fixedCents;
  return Math.min(Math.max(fee, 0), amountCents);
}

/** Lo que se devuelve al cancelar, según el porcentaje de la política del club. */
export function refundCents(paidCents: number, refundPercent: number, alreadyRefundedCents = 0): number {
  const pct = Math.min(Math.max(refundPercent, 0), 100);
  const target = Math.floor((paidCents * pct) / 100);
  return Math.max(0, Math.min(target, paidCents - alreadyRefundedCents));
}

/** Reparte un importe entre `n` jugadores; los céntimos sobrantes van a los primeros. */
export function splitCents(amountCents: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(amountCents / n);
  const rest = amountCents - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Comparación en tiempo constante (evita ataques de temporización). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/**
 * Verifica la firma de un aviso (webhook) de Stripe: cabecera
 * «Stripe-Signature: t=…,v1=…», HMAC-SHA256 de «t.cuerpo» con el secreto.
 * Rechaza avisos con más de `toleranceSeconds` de antigüedad.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  toleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  const v1 = header
    .split(",")
    .filter((p) => p.trim().startsWith("v1="))
    .map((p) => p.trim().slice(3));
  if (!Number.isFinite(t) || v1.length === 0 || Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`)));
  return v1.some((s) => safeEqual(s, sig));
}

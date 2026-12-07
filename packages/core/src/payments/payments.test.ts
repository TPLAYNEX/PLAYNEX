import { describe, expect, it } from "vitest";
import { platformFeeCents, refundCents, splitCents, verifyStripeSignature } from "./payments";

describe("dinero en céntimos", () => {
  it("comisión con porcentaje y fijo, sin pasar del importe", () => {
    expect(platformFeeCents(3000, 250, 25)).toBe(100);
    expect(platformFeeCents(10, 1000, 50)).toBe(10);
    expect(platformFeeCents(0, 250)).toBe(0);
  });
  it("devoluciones según la política y lo ya devuelto", () => {
    expect(refundCents(3000, 100)).toBe(3000);
    expect(refundCents(3000, 50)).toBe(1500);
    expect(refundCents(3000, 50, 1000)).toBe(1500);
    expect(refundCents(3000, 100, 2500)).toBe(500);
    expect(refundCents(999, 33)).toBe(329);
  });
  it("reparto entre jugadores sin perder céntimos", () => {
    expect(splitCents(3000, 4)).toEqual([750, 750, 750, 750]);
    expect(splitCents(1001, 4)).toEqual([251, 250, 250, 250]);
    expect(splitCents(1001, 4).reduce((a, b) => a + b, 0)).toBe(1001);
  });
});

describe("firma de Stripe", () => {
  const secret = "whsec_prueba";
  const sign = async (t: number, body: string) => {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const s = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`));
    return [...new Uint8Array(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  it("acepta una firma correcta y rechaza cambios, firmas viejas o ausentes", async () => {
    const body = '{"id":"evt_1"}';
    const now = 1_800_000_000;
    const v1 = await sign(now, body);
    expect(await verifyStripeSignature(body, `t=${now},v1=${v1}`, secret, 300, now)).toBe(true);
    expect(await verifyStripeSignature(body + " ", `t=${now},v1=${v1}`, secret, 300, now)).toBe(false);
    expect(await verifyStripeSignature(body, `t=${now},v1=${v1}`, secret, 300, now + 1000)).toBe(false);
    expect(await verifyStripeSignature(body, null, secret, 300, now)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { checkInstructions, countChars, INSTRUCTIONS_MAX, nextMeta, normalizeInstructions, sha256Hex } from "./instructions";

const big = (n: number) => Array.from({ length: n }, (_, i) => (i % 97 === 96 ? "\n" : "abcdefghijñ áéí 18."[i % 19])).join("");

describe("instrucciones permanentes", () => {
  it("admite al menos 50.000 caracteres", () => {
    expect(INSTRUCTIONS_MAX).toBeGreaterThanOrEqual(50_000);
    expect(checkInstructions(big(50_000))).toMatchObject({ chars: 50_000, ok: true, available: INSTRUCTIONS_MAX - 50_000 });
    expect(checkInstructions(big(INSTRUCTIONS_MAX + 1)).ok).toBe(false);
  });

  it("cuenta letras reales y normaliza los saltos de línea sin perder texto", () => {
    expect(countChars("pádel 🎾")).toBe(7);
    expect(normalizeInstructions("a\r\nb\rc\nd")).toBe("a\nb\nc\nd");
  });

  it("la huella detecta cualquier cambio y la versión solo sube si cambia el texto", async () => {
    const a = await sha256Hex(big(20_000));
    expect(a).toHaveLength(64);
    expect(await sha256Hex(big(20_000))).toBe(a);
    expect(await sha256Hex(big(19_999))).not.toBe(a);
    const now = new Date("2026-12-17T01:00:00Z");
    const m1 = nextMeta(null, 20_000, a, now);
    expect(m1.version).toBe(1);
    expect(nextMeta(m1, 20_000, a, now).version).toBe(1);
    expect(nextMeta(m1, 19_999, "otra", now).version).toBe(2);
  });
});

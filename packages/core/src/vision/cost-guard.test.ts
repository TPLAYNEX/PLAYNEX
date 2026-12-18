import { describe, expect, it } from "vitest";
import { actualCost, planV3, reserveStroke, STROKE_CAP_USD, type StrokePlan } from "./cost-guard";

const one = (model: string, maxOutput: number, minOutput = maxOutput): StrokePlan => ({
  model,
  paidRetries: 0,
  calls: [{ name: "x", freshInput: 1000, cacheable: 10000, cacheHitExpected: false, maxOutput, minOutput, expectedOutput: Math.min(maxOutput, 1000) }],
});

describe("control de coste por golpe completo", () => {
  it("bloquea si la tarifa del modelo no es conocida", () => {
    const r = reserveStroke(one("modelo-desconocido", 1000));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("unknown_price");
  });

  it("reserva el peor caso: salida máxima, caché cobrada como escritura y +10 % sobre la entrada estimada", () => {
    const r = reserveStroke(one("gpt-6.3-astra", 1000));
    // (1.000 × 8 + 10.000 × 10) × 1,1 + 1.000 × 40 = 158.800 / 1e6
    expect(r.ok && r.worstUsd).toBe(0.1588);
    expect(reserveStroke({ ...one("gpt-6.3-astra", 1000), inputMargin: 0 }).ok && reserveStroke({ ...one("gpt-6.3-astra", 1000), inputMargin: 0 })).toMatchObject({ worstUsd: 0.148 });
  });

  it("ajusta las salidas solo hasta su mínimo de calidad; si no cabe, bloquea en lugar de degradar", () => {
    const fit = reserveStroke(one("gpt-6.3-astra", 6000, 3000));
    expect(fit.ok && fit.fitted).toBe(true);
    expect(fit.ok && fit.worstUsd).toBeLessThanOrEqual(STROKE_CAP_USD);
    const no = reserveStroke(one("gpt-6.3-astra", 9000, 6000));
    expect(no.ok).toBe(false);
    if (!no.ok) expect(no.reason).toBe("over_cap");
  });

  it("incluye los reintentos de pago reservados", () => {
    const base = reserveStroke(one("gpt-6.2-sol", 1000));
    const retry = reserveStroke({ ...one("gpt-6.2-sol", 1000), paidRetries: 1 });
    expect(retry.ok && base.ok && retry.worstUsd).toBeCloseTo(base.ok ? base.worstUsd * 2 : 0, 5);
  });

  it("V3 con GPT-6.3 Astra no cabe en 0,30 USD en el peor caso; con GPT-6.2 Sol sí (sin cambiar el modelo sin permiso)", () => {
    const astra = reserveStroke(planV3("gpt-6.3-astra", { imageTokens: 9095, observeChars: 2500, rubricChars: 14000 }));
    const sol = reserveStroke(planV3("gpt-6.2-sol", { imageTokens: 9095, observeChars: 2500, rubricChars: 14000 }));
    expect(astra.ok).toBe(false);
    expect(sol.ok).toBe(true);
    expect(sol.ok && sol.worstUsd).toBeLessThan(STROKE_CAP_USD);
  });

  it("coste real: cada token una sola vez, a su tarifa", () => {
    expect(actualCost("gpt-6.3-astra", { input: 13651, cached: 0, cacheWrite: 0, output: 4016 })).toBe(0.269848);
    expect(actualCost("gpt-6.3-astra", { input: 10000, cached: 6000, cacheWrite: 3000, output: 0 })).toBe(0.0404);
    expect(actualCost("x", { input: 1, cached: 0, cacheWrite: 0, output: 1 })).toBeNull();
  });
});

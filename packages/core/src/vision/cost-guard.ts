/**
 * GNOHUB · control de coste por golpe COMPLETO (laboratorio).
 *
 * Antes de cualquier llamada se reserva el PEOR CASO de todas las llamadas del golpe: imágenes,
 * instrucciones, salida máxima (incluye el razonamiento, que cuenta como salida), la revisión
 * obligatoria de evidencias, el informe y los reintentos de pago. Si la tarifa del modelo no es
 * conocida, o el peor caso no cabe en el límite sin bajar las salidas por debajo de su mínimo de
 * calidad, se BLOQUEA (no se degrada la evaluación para que quepa).
 *
 * Peor caso por llamada: lo que podría ir a caché se cobra como ESCRITURA de caché (fallo de
 * caché + escritura, la tarifa más alta), el resto como entrada normal y la salida a su máximo.
 */

/** Tarifas oficiales por millón de tokens (USD), revisadas el 17-12-2026 en la web de OpenAI. */
export const PRICES_AS_OF = "2026-12-17";
export const OPENAI_PRICES: Record<string, { input: number; cached: number; write: number; output: number }> = {
  "gpt-6.3-astra": { input: 8, cached: 0.4, write: 10, output: 40 },
  "gpt-6.2-astra": { input: 8, cached: 0.4, write: 10, output: 40 },
  "gpt-6-astra": { input: 10, cached: 1, write: 12.5, output: 50 },
  "gpt-6.2-sol": { input: 2, cached: 0.1, write: 2.5, output: 10 },
  "gpt-6-sol": { input: 2, cached: 0.2, write: 2.5, output: 10 },
  "gpt-6.1-terra": { input: 1, cached: 0.05, write: 1.25, output: 5 },
  "gpt-6-luna": { input: 0.1, cached: 0.01, write: 0.125, output: 0.5 },
};

/** Límite acordado por golpe completo. */
export const STROKE_CAP_USD = 0.3;

export type CallPlan = {
  name: string;
  /** Tokens que cambian en cada llamada (se cobran como entrada normal). */
  freshInput: number;
  /** Tokens repetidos entre llamadas (imágenes, escala del golpe): caché si acierta, escritura si no. */
  cacheable: number;
  /** ¿Se espera acierto de caché (segunda llamada del mismo golpe)? Solo afecta al coste esperado. */
  cacheHitExpected: boolean;
  /** Salida máxima permitida (max_output_tokens) y mínimo por debajo del cual se degrada la calidad. */
  maxOutput: number;
  minOutput: number;
  /** Salida esperada (medida o estimada) para el coste esperado. */
  expectedOutput: number;
  /** La revisión obligatoria solo ocurre si falta evidencia; se reserva siempre. */
  conditional?: boolean;
};

export type StrokePlan = {
  model: string;
  calls: CallPlan[];
  /** Reintentos de PAGO reservados (repiten la llamada más cara). */
  paidRetries: number;
  /**
   * Margen sobre los tokens de ENTRADA en el peor caso (por defecto 10 %): la entrada se ESTIMA
   * (texto ≈ caracteres / 3,1; imágenes por regla), mientras que la salida queda GARANTIZADA por
   * max_output_tokens. Con el margen, la reserva cubre el error de estimación medido (+3 %).
   */
  inputMargin?: number;
};

export type CallCost = { name: string; worstUsd: number; expectedUsd: number; maxOutput: number };
export type Reservation =
  | { ok: true; model: string; capUsd: number; worstUsd: number; expectedUsd: number; calls: CallCost[]; fitted: boolean; pricesAsOf: string }
  | { ok: false; reason: "unknown_price" | "over_cap"; model: string; capUsd: number; worstUsd: number | null; minimumWorstUsd: number | null; detail: string };

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

function cost(p: { input: number; cached: number; write: number; output: number }, c: CallPlan, out: number, margin: number) {
  const worst = ((c.freshInput * p.input + c.cacheable * p.write) * (1 + margin) + out * p.output) / 1e6;
  const expected = (c.freshInput * p.input + c.cacheable * (c.cacheHitExpected ? p.cached : p.write) + Math.min(out, c.expectedOutput) * p.output) / 1e6;
  return { worst, expected };
}

function total(p: { input: number; cached: number; write: number; output: number }, plan: StrokePlan, outs: number[]) {
  const per = plan.calls.map((c, i) => ({ ...cost(p, c, outs[i]!, plan.inputMargin ?? 0.1), name: c.name, maxOutput: outs[i]! }));
  const retry = plan.paidRetries > 0 ? Math.max(0, ...per.map((x) => x.worst)) * plan.paidRetries : 0;
  return { per, worst: per.reduce((a, x) => a + x.worst, 0) + retry, expected: per.reduce((a, x) => a + x.expected, 0) };
}

/**
 * Reserva el peor caso del golpe completo. Si no cabe, reduce las salidas máximas en proporción
 * SIN bajar de su mínimo; si ni así cabe, bloquea.
 */
export function reserveStroke(plan: StrokePlan, capUsd = STROKE_CAP_USD): Reservation {
  const p = OPENAI_PRICES[plan.model];
  if (!p) return { ok: false, reason: "unknown_price", model: plan.model, capUsd, worstUsd: null, minimumWorstUsd: null, detail: `Sin tarifa oficial registrada para ${plan.model}: no se llama.` };
  const maxOuts = plan.calls.map((c) => c.maxOutput);
  const full = total(p, plan, maxOuts);
  if (full.worst <= capUsd)
    return { ok: true, model: plan.model, capUsd, worstUsd: r6(full.worst), expectedUsd: r6(full.expected), calls: full.per.map((x) => ({ name: x.name, worstUsd: r6(x.worst), expectedUsd: r6(x.expected), maxOutput: x.maxOutput })), fitted: false, pricesAsOf: PRICES_AS_OF };
  const minOuts = plan.calls.map((c) => c.minOutput);
  const floor = total(p, plan, minOuts);
  if (floor.worst > capUsd)
    return { ok: false, reason: "over_cap", model: plan.model, capUsd, worstUsd: r6(full.worst), minimumWorstUsd: r6(floor.worst), detail: "El peor caso no cabe en el límite ni con las salidas mínimas de calidad: se bloquea en lugar de degradar." };
  // Búsqueda del mayor factor de salida (entre el mínimo y el máximo) que cabe
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    const outs = plan.calls.map((c) => Math.floor(c.minOutput + (c.maxOutput - c.minOutput) * m));
    if (total(p, plan, outs).worst <= capUsd) lo = m;
    else hi = m;
  }
  const outs = plan.calls.map((c) => Math.floor(c.minOutput + (c.maxOutput - c.minOutput) * lo));
  const fit = total(p, plan, outs);
  return { ok: true, model: plan.model, capUsd, worstUsd: r6(fit.worst), expectedUsd: r6(fit.expected), calls: fit.per.map((x) => ({ name: x.name, worstUsd: r6(x.worst), expectedUsd: r6(x.expected), maxOutput: x.maxOutput })), fitted: true, pricesAsOf: PRICES_AS_OF };
}

/** Coste real de una llamada con su uso devuelto por OpenAI (cada token una sola vez, a su tarifa). */
export function actualCost(model: string, u: { input: number; cached: number; cacheWrite: number; output: number }): number | null {
  const p = OPENAI_PRICES[model];
  if (!p) return null;
  const cached = Math.min(u.input, Math.max(0, u.cached));
  const write = Math.min(u.input - cached, Math.max(0, u.cacheWrite));
  return r6(((u.input - cached - write) * p.input + cached * p.cached + write * p.write + u.output * p.output) / 1e6);
}

/** Tokens aproximados de un texto en español (≈ 3,1 caracteres por token, calibrado con peticiones reales). */
export const textTokens = (chars: number) => Math.ceil(chars / 3.1);

/**
 * Plan estándar de un golpe V3 (observación + evaluación + revisión obligatoria reservada + informe
 * sin coste). `imageTokens` = todas las imágenes; textos en caracteres.
 */
export function planV3(model: string, o: { imageTokens: number; observeChars: number; rubricChars: number; observationOutChars?: number; paidRetries?: number }): StrokePlan {
  const obsOut = textTokens(o.observationOutChars ?? 4500);
  return {
    model,
    paidRetries: o.paidRetries ?? 0,
    calls: [
      // Paso 1: imágenes + instrucciones cortas; las imágenes se escriben en caché para el paso 2
      { name: "observación", freshInput: textTokens(o.observeChars), cacheable: o.imageTokens, cacheHitExpected: false, maxOutput: 2000, minOutput: 1400, expectedOutput: obsOut + 400 },
      // Paso 2: mismas imágenes (lectura de caché) + escala del golpe + observación del paso 1
      { name: "evaluación", freshInput: obsOut, cacheable: o.imageTokens + textTokens(o.rubricChars), cacheHitExpected: true, maxOutput: 3200, minOutput: 2200, expectedOutput: 2600 },
      // Revisión obligatoria de evidencias (solo si falta evidencia; reservada siempre)
      { name: "revisión de evidencias", freshInput: 900, cacheable: o.imageTokens + textTokens(o.rubricChars), cacheHitExpected: true, maxOutput: 900, minOutput: 600, expectedOutput: 500, conditional: true },
    ],
  };
}

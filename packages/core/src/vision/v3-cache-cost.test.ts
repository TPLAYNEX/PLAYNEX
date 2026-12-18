import { describe, expect, it } from "vitest";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import { RUBRIC_VOLEA_CORTADA } from "./rubric-volea";
import { openaiV3Evaluator, usageCost, V3_MAX_OUTPUT, V3_TRIAL_CAP_USD, type V3Authorization, type V3ImageSource, type V3Request, type V3Transport } from "./v3-openai";
import { memoryStore, runV3, type CallUsage, type V3Input } from "./v3-pipeline";

const SOL = { input: 2, output: 10, cached: 0.1, write: 2.5 };
function body(): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
  const pts: [number, number, number][] = [[LM.nose, 0.5, 0.25], [LM.lShoulder, 0.44, 0.33], [LM.rShoulder, 0.56, 0.33], [LM.lElbow, 0.4, 0.42], [LM.rElbow, 0.62, 0.42], [LM.lWrist, 0.38, 0.5], [LM.rWrist, 0.66, 0.36], [LM.lHip, 0.46, 0.55], [LM.rHip, 0.54, 0.55], [LM.lKnee, 0.45, 0.7], [LM.rKnee, 0.55, 0.7], [LM.lAnkle, 0.45, 0.85], [LM.rAnkle, 0.56, 0.85]];
  for (const [i, x, y] of pts) lm[i] = { x, y, v: 0.95 };
  return lm;
}
const pose: PoseFrame[] = Array.from({ length: 46 }, (_, i) => ({ t: i / 30, lm: body() }));
const SHEETS = Array.from({ length: 4 }, () => ({ w: 1120, h: 1494 }));
const input = (): V3Input => ({ analysisId: "ref-1", stroke: "volea_cortada_derecha", hand: "left", perspectiveDeg: 45, videoW: 2160, videoH: 3840, duration: 1.52, impactT: 1.03, pose, overviewSheets: SHEETS, model: "gpt-6.2-sol" });
const AUTH: V3Authorization = { approved: true, approvedBy: "José", until: "2026-12-31T00:00:00Z", model: "gpt-6.2-sol", maxUsdPerStroke: 0.172, prices: { input: 2, output: 10 } };
const NOW = () => new Date("2026-12-18T08:30:00Z");
const images: V3ImageSource = { async render(plan) { return { sheets: SHEETS.map((s, i) => ({ label: `hoja ${i + 1}`, ...s, dataUrl: "data:image/jpeg;base64,AA" })), crops: plan.images.map((p) => ({ label: p.role, w: p.outW, h: p.outH, dataUrl: "data:image/jpeg;base64,AA" })) }; } };
const evalJson = JSON.stringify({ sections: RUBRIC_VOLEA_CORTADA.sections.map((s) => ({ key: s.key, criteria: s.criteria.map((c) => ({ id: c.id, level: 7, status: "seen", clarity: 0.8, frames: ["a", "b"], sequence: 3, phaseCovered: true, positives: ["v"], missingForNext: "x", deficiencies: [], reason: null })) })), deficiencies: [], coherence: 7 });

/** Transporte FALSO: recuento fijo por llamada y consumo configurable por fase. */
function fake(inTok: number, usage: (r: V3Request) => Partial<CallUsage> | Error = () => ({})) {
  const created: V3Request[] = [];
  const t: V3Transport = {
    countInputTokens: async () => inTok,
    async create(r) {
      created.push(r);
      const u = usage(r);
      if (u instanceof Error) throw u;
      return { status: "completed", text: r.phase === "evaluate" ? evalJson : r.phase === "review" ? '{"decisions":[]}' : "observación", usage: { input: inTok, cached: 0, cacheWrite: 0, output: 1200, ...u } };
    },
  };
  return { t, created };
}
const run = (t: V3Transport, extra: { alreadySpentUsd?: number; reuseObservation?: string } = {}) => {
  const ev = openaiV3Evaluator({ model: "gpt-6.2-sol", transport: t, images, authorization: AUTH, now: NOW, ...extra });
  return runV3(input(), ev, { store: memoryStore(), spendAllowed: true, capUsd: V3_TRIAL_CAP_USD, maxUnbilledRetries: 0 }).then((r) => ({ r, ev }));
};

describe("coste con escritura en caché (Sol, tarifa estándar)", () => {
  it("cada token se cobra UNA vez a su tarifa: normal 2, lectura 0,10, escritura 30 min 2,5 ($/M)", () => {
    expect(usageCost({ input: 10_000, cached: 0, cacheWrite: 0, output: 1000 }, SOL).usd).toBe(0.03);
    expect(usageCost({ input: 10_000, cached: 0, cacheWrite: 10_000, output: 1000 }, SOL).usd).toBe(0.035);
    expect(usageCost({ input: 10_000, cached: 6000, cacheWrite: 4000, output: 1000 }, SOL).usd).toBe(0.0206);
  });
  it("12 h (no solicitada) se cuenta a 2,5 × entrada y es anomalía; leídos + escritos > entrada se cuenta completo (sobrestima) y es anomalía", () => {
    const a = usageCost({ input: 10_000, cached: 0, cacheWrite: 10_000, cacheWrite12h: 10_000, output: 0 }, SOL);
    expect(a.usd).toBe(0.05);
    expect(a.anomaly).toContain("12 h");
    const b = usageCost({ input: 4583, cached: 3945, cacheWrite: 4580, output: 15 }, SOL);
    expect(b.anomaly).toContain("leídos + escritos");
    expect(b.usd).toBeGreaterThan(usageCost({ input: 4583, cached: 3945, cacheWrite: 638, output: 15 }, SOL).usd);
  });
  it("reserva: entrada estándar (caché desactivada) de las tres fases + salidas máximas + el MAYOR recargo posible de una sola llamada", async () => {
    const { t } = fake(10_000);
    const ev = openaiV3Evaluator({ model: "gpt-6.2-sol", transport: t, images, authorization: AUTH, now: NOW });
    const { planImages } = await import("./image-plan");
    const plan = planImages({ pose, videoW: 2160, videoH: 3840, impactT: 1.03, hand: "left", duration: 1.52, overviewSheets: SHEETS });
    const pf = await ev.preflight!({ images: plan, observePrompt: "x", rubric: RUBRIC_VOLEA_CORTADA, rubricText: "y" });
    // observe 10.000 · evaluate 10.000 + 2.000 · review 10.000 + máximo exacto del texto de revisión, a 2 $/M;
    // más el MAYOR recargo posible (0,5 $/M) de una sola llamada
    const { reviewTextMaxBytes } = await import("./v3-openai");
    const rv = 10_000 + reviewTextMaxBytes(RUBRIC_VOLEA_CORTADA);
    const expected = ((10_000 + 12_000 + rv) * 2 + Math.max(12_000, rv) * 0.5 + (V3_MAX_OUTPUT.observe + V3_MAX_OUTPUT.evaluate + V3_MAX_OUTPUT.review) * 10) / 1e6;
    expect(pf.worstUsd).toBeCloseTo(expected, 6);
  });
  it("si el proveedor escribe en caché pese a desactivarla: se cobra a 2,5, se detiene tras esa llamada y el total no pasa de la reserva", async () => {
    for (const phase of ["observe", "evaluate"]) {
      const { t, created } = fake(12_000, (r) => (r.phase === phase ? { cacheWrite: 12_000 } : {}));
      const { r, ev } = await run(t);
      expect(r.status).toBe("failed");
      expect(created.at(-1)!.phase).toBe(phase);
      const last = ev.ledger.calls.at(-1)!;
      expect(last.costUsd).toBe(r6((12_000 * 2.5 + 1200 * 10) / 1e6));
      expect(ev.ledger.spentUsd).toBeLessThanOrEqual(V3_TRIAL_CAP_USD);
    }
  });
  it("cobro desconocido (error sin saber si se cobró) → se apunta su peor caso completo y se detiene, sin reintento", async () => {
    const { t, created } = fake(12_000, (r) => (r.phase === "observe" ? new Error("conexión cortada") : {}));
    const { r, ev } = await run(t);
    expect(r.status).toBe("failed");
    expect(created.length).toBe(1);
    expect(ev.ledger.spentUsd).toBe(ev.ledger.calls[0]!.worstUsd);
    expect(ev.ledger.calls[0]!.worstUsd).toBe(r6((12_000 * 2 + 12_000 * 0.5 + V3_MAX_OUTPUT.observe * 10) / 1e6));
  });
  it("12 h no pedida, datos ambiguos o entrada mayor que la contada → se detiene tras esa llamada", async () => {
    for (const u of [{ cacheWrite: 12_000, cacheWrite12h: 12_000 }, { cached: 9000, cacheWrite: 9000 }, { input: 15_000 }]) {
      const { t, created } = fake(12_000, () => u);
      const { r } = await run(t);
      expect(r.status).toBe("failed");
      expect(created.length).toBe(1);
    }
  });
  it("el tope de 0,172 incluye lo gastado en intentos anteriores: si no cabe, se bloquea antes de llamar", async () => {
    const { t, created } = fake(12_000);
    const { r } = await run(t, { alreadySpentUsd: 0.1 });
    expect(r.status).toBe("blocked");
    expect(r.status === "blocked" && r.detail).toContain("ya gastado 0.1");
    expect(created.length).toBe(0);
    const { r: r2 } = await run(fake(12_000).t, { alreadySpentUsd: 0.172 });
    expect(r2.status === "blocked" && r2.detail).toContain("ya gastó");
  });
  it("observación ya pagada con entradas idénticas → se reutiliza sin llamar y no se reserva su coste", async () => {
    const { t, created } = fake(12_000);
    const { r, ev } = await run(t, { reuseObservation: "observación anterior" });
    expect(r.status).toBe("completed");
    expect(created.map((c) => c.phase)).toEqual(["evaluate"]);
    expect(created[0]!.text.join(" ")).toContain("observación anterior");
    expect(ev.ledger.calls[0]!.phase).toContain("reutilizada");
  });
});

function r6(x: number) {
  return Math.round(x * 1e6) / 1e6;
}

describe("revisión: texto compacto sin pérdida y reserva exacta", () => {
  it("todos los criterios caben siempre (nunca se recorta) y el máximo es menor que el respaldo de 3.000 bytes", async () => {
    const { reviewLine, reviewTextMaxBytes } = await import("./v3-openai");
    const max = reviewTextMaxBytes(RUBRIC_VOLEA_CORTADA);
    const all = RUBRIC_VOLEA_CORTADA.sections.flatMap((s) => s.criteria.map((c) => reviewLine({ section: s.key, criterion: c.id, level: 9.5, missing: ["fotogramas ≥ 2", "claridad ≥ 0.85", "secuencia ≥ 3", "qué falta para el nivel siguiente", "evidencias positivas ≥ 2 (la ausencia de errores no basta)", "fase completa vista", "todos los criterios clave del apartado vistos"] })));
    expect(new TextEncoder().encode(all.join("\n")).length).toBeLessThanOrEqual(max);
    expect(max).toBeLessThan(3000);
    expect(all[0]).toMatch(/^positioning_distance\.distancia 9\.5: F2 C0\.85 S3 N P2 FA K$/);
  });
});

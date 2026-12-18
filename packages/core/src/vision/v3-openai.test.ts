import { describe, expect, it } from "vitest";
import { imageTokens } from "./image-plan";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import { RUBRIC_VOLEA_CORTADA, rubricText } from "./rubric-volea";
import { toCompactEval, forbiddenReference, openaiV3Evaluator, V3_MAX_OUTPUT, V3_TRIAL_CAP_USD, type V3Authorization, type V3ImageSource, type V3Request, type V3Transport } from "./v3-openai";
import { memoryStore, runV3, type V3Input } from "./v3-pipeline";

function body(): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
  const pts: [number, number, number][] = [[LM.nose, 0.5, 0.25], [LM.lShoulder, 0.44, 0.33], [LM.rShoulder, 0.56, 0.33], [LM.lElbow, 0.4, 0.42], [LM.rElbow, 0.62, 0.42], [LM.lWrist, 0.38, 0.5], [LM.rWrist, 0.66, 0.36], [LM.lHip, 0.46, 0.55], [LM.rHip, 0.54, 0.55], [LM.lKnee, 0.45, 0.7], [LM.rKnee, 0.55, 0.7], [LM.lAnkle, 0.45, 0.85], [LM.rAnkle, 0.56, 0.85]];
  for (const [i, x, y] of pts) lm[i] = { x, y, v: 0.95 };
  return lm;
}
const pose: PoseFrame[] = Array.from({ length: 46 }, (_, i) => ({ t: i / 30, lm: body() }));
// Las 4 hojas que guarda cada análisis (vista general + 3 a cámara lenta)
const SHEETS = Array.from({ length: 4 }, () => ({ w: 1120, h: 1494 }));
const input = (o: Partial<V3Input> = {}): V3Input => ({ analysisId: "ref-1", stroke: "volea_cortada_derecha", hand: "right", perspectiveDeg: 45, videoW: 2160, videoH: 3840, duration: 1.52, impactT: 1.03, pose, overviewSheets: SHEETS, model: "gpt-6.2-sol", ...o });
const AUTH: V3Authorization = { approved: true, approvedBy: "José", until: "2026-12-31T00:00:00Z", model: "gpt-6.2-sol", maxUsdPerStroke: 0.172, prices: { input: 2, output: 10 } };
const NOW = () => new Date("2026-12-18T00:30:00Z");

const imagesSource: V3ImageSource = {
  async render(plan) {
    return { sheets: SHEETS.map((s, i) => ({ label: `hoja ${i + 1}`, ...s, dataUrl: "data:image/jpeg;base64,AA" })), crops: plan.images.map((p) => ({ label: p.role, w: p.outW, h: p.outH, dataUrl: "data:image/jpeg;base64,AA" })) };
  },
};
const count = (r: V3Request) => r.images.reduce((a, i) => a + imageTokens(i.w, i.h), 0) + Math.ceil(new TextEncoder().encode([r.instructions, ...r.text, JSON.stringify(r.schema ?? "")].join("\n")).length / 3) + 12;

function evalJson(level: number) {
  return JSON.stringify(
    toCompactEval({
      sections: RUBRIC_VOLEA_CORTADA.sections.map((s) => ({ key: s.key, criteria: s.criteria.map((c) => ({ id: c.id, level, status: "seen", clarity: 0.8, frames: ["-0,10", "0,00"], sequence: 3, phaseCovered: true, positives: ["visible"], missingForNext: "más estabilidad", deficiencies: [], reason: null })) })),
      deficiencies: [],
      coherence: level,
    }),
  );
}

/** Transporte FALSO: nunca hace red; registra peticiones y responde según la fase. */
function fakeTransport(o: { countFails?: boolean; countScale?: number; failOn?: { phase: string; billed: boolean; times?: number }; overUse?: boolean; cacheWrite?: boolean } = {}): V3Transport & { created: V3Request[]; counted: number } {
  let fails = o.failOn?.times ?? 1;
  const t = {
    created: [] as V3Request[],
    counted: 0,
    async countInputTokens(r: V3Request) {
      t.counted++;
      if (o.countFails) throw new Error("sin recuento");
      return count(r) * (o.countScale ?? 1);
    },
    async create(r: V3Request) {
      t.created.push(r);
      if (o.failOn?.phase === r.phase && fails > 0) {
        fails--;
        throw Object.assign(new Error("fallo simulado"), { billed: o.failOn.billed });
      }
      const out = { observe: 1500, evaluate: 2600, review: 400 }[r.phase];
      const text = r.phase === "observe" ? "Observación de prueba" : r.phase === "evaluate" ? evalJson(7) : JSON.stringify({ d: [] });
      return { status: "completed" as const, text, usage: { input: count(r) + (o.overUse ? 5000 : 0), cached: 0, cacheWrite: o.cacheWrite ? 100 : 0, output: out } };
    },
  };
  return t;
}
const run = (t: V3Transport, auth: V3Authorization | null = AUTH, i = input()) => {
  const ev = openaiV3Evaluator({ model: i.model, transport: t, images: imagesSource, authorization: auth, now: NOW });
  return runV3(i, ev, { store: memoryStore(), spendAllowed: true }).then((r) => ({ r, ev }));
};

describe("adaptador real V3 con transporte falso (sin red ni claves)", () => {
  it("bloqueado por defecto: sin autorización no cuenta ni envía nada", async () => {
    const t = fakeTransport();
    const { r } = await run(t, null);
    expect(r.status === "blocked" && r.reason).toBe("preflight");
    expect(t.created.length).toBe(0);
    expect(t.counted).toBe(0);
  });

  it("bloquea autorización caducada, otro modelo o tarifa distinta de la registrada", async () => {
    for (const a of [{ ...AUTH, until: "2026-12-01T00:00:00Z" }, { ...AUTH, model: "gpt-6.3-astra" }, { ...AUTH, prices: { input: 1, output: 10 } }]) {
      const t = fakeTransport();
      const { r } = await run(t, a);
      expect(r.status).toBe("blocked");
      expect(t.created.length).toBe(0);
    }
  });

  it("sin límite verificable de la entrada (el proveedor no la cuenta) → no se envía", async () => {
    const t = fakeTransport({ countFails: true });
    const { r } = await run(t);
    expect(r.status === "blocked" && r.detail).toContain("no_input_bound");
    expect(t.created.length).toBe(0);
  });

  it("si el peor caso de las tres fases supera 0,172 USD se bloquea ANTES de la primera llamada", async () => {
    const t = fakeTransport({ countScale: 3 });
    const { r } = await run(t);
    expect(r.status === "blocked" && r.detail).toContain("over_cap");
    expect(t.created.length).toBe(0);
  });

  it("nunca acepta un tope mayor de 0,172 aunque la autorización diga más", async () => {
    const t = fakeTransport();
    const { ev } = await run(t, { ...AUTH, maxUsdPerStroke: 5 });
    expect(ev.ledger.capUsd).toBe(V3_TRIAL_CAP_USD);
  });

  it("flujo completo: 4 hojas + 11 recortes, gasto total ≤ 0,172 y peticiones con salida máxima por fase", async () => {
    const t = fakeTransport();
    const { r, ev } = await run(t);
    expect(r.status).toBe("completed");
    if (r.status !== "completed") return;
    expect(r.simulated).toBe(false);
    expect(t.created.map((c) => c.phase)).toEqual(["observe", "evaluate"]);
    for (const c of t.created) {
      // La evaluación tiene garantizados 3.200 y se amplía con el saldo (hasta 8.000); el resto, fijos
      if (c.phase === "evaluate") {
        expect(c.maxOutputTokens).toBeGreaterThanOrEqual(V3_MAX_OUTPUT.evaluate);
        expect(c.maxOutputTokens).toBeLessThanOrEqual(8000);
      } else expect(c.maxOutputTokens).toBe(V3_MAX_OUTPUT[c.phase]);
      expect(c.store).toBe(false);
      expect(c.images.length).toBe(15);
    }
    expect(ev.ledger.spentUsd).toBeLessThanOrEqual(0.172);
    expect(r.score!.score100).toBe(70);
  });

  it("no envía notas de referencia: el detector las reconoce y los textos propios pasan", async () => {
    expect(forbiddenReference(["ChatGPT le dio 8,9"])).not.toBe(null);
    expect(forbiddenReference(["el entrenador puso un 6"])).not.toBe(null);
    expect(forbiddenReference(["nota: 8.9/10"])).not.toBe(null);
    const t = fakeTransport();
    await run(t);
    const sent = t.created.flatMap((c) => [c.instructions, ...c.text]);
    expect(forbiddenReference(sent)).toBe(null);
    expect(forbiddenReference([rubricText(RUBRIC_VOLEA_CORTADA, "forehand"), rubricText(RUBRIC_VOLEA_CORTADA, "backhand")])).toBe(null);
    expect(sent.join(" ")).not.toMatch(/8[,.]9|ChatGPT/);
  });

  it("sin reintentos de pago: un fallo cobrado detiene el golpe y se apunta su peor caso", async () => {
    const t = fakeTransport({ failOn: { phase: "evaluate", billed: true } });
    const { r, ev } = await run(t);
    expect(r.status).toBe("failed");
    expect(t.created.filter((c) => c.phase === "evaluate").length).toBe(1);
    expect(ev.ledger.spentUsd).toBeLessThanOrEqual(0.172);
    expect(ev.ledger.calls.at(-1)!.costUsd).toBe(ev.ledger.calls.at(-1)!.worstUsd);
  });

  it("un error de origen desconocido se trata como cobrado (no se reintenta)", async () => {
    const t = fakeTransport({ failOn: { phase: "observe", billed: undefined as unknown as boolean } });
    const { r } = await run(t);
    expect(r.status).toBe("failed");
    expect(t.created.length).toBe(1);
  });

  it("un rechazo previo NO cobrado (p. ej. 429) se puede repetir gratis", async () => {
    const t = fakeTransport({ failOn: { phase: "observe", billed: false } });
    const { r } = await run(t);
    expect(r.status).toBe("completed");
    expect(t.created.filter((c) => c.phase === "observe").length).toBe(2);
  });

  it("consumo por encima del límite contado → se detiene", async () => {
    const t = fakeTransport({ overUse: true });
    const { r } = await run(t);
    expect(r.status).toBe("failed");
    expect(t.created.length).toBe(1);
  });

  it("escritura en caché pese a desactivarla → se cobra a 2,5 $/M, se detiene tras esa llamada y no pasa de 0,172", async () => {
    const t = fakeTransport({ cacheWrite: true });
    const { r, ev } = await run(t);
    expect(r.status).toBe("failed");
    expect(t.created.length).toBe(1);
    const first = ev.ledger.calls[0]!;
    const u = { input: count(t.created[0]!) };
    expect(first.costUsd).toBeCloseTo(((u.input - 100) * 2 + 100 * 2.5 + 1500 * 10) / 1e6, 6);
    expect(ev.ledger.spentUsd).toBeLessThanOrEqual(V3_TRIAL_CAP_USD);
  });

  it("imágenes que no coinciden con el plan → bloqueado sin enviar", async () => {
    const t = fakeTransport();
    const bad: V3ImageSource = { async render(plan) { const r = await imagesSource.render(plan); return { ...r, crops: r.crops.map((c) => ({ ...c, w: c.w + 2 })) }; } };
    const ev = openaiV3Evaluator({ model: "gpt-6.2-sol", transport: t, images: bad, authorization: AUTH, now: NOW });
    const r = await runV3(input(), ev, { store: memoryStore(), spendAllowed: true });
    expect(r.status === "blocked" && r.detail).toContain("images_mismatch");
    expect(t.created.length).toBe(0);
  });
});

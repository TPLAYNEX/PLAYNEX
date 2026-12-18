import { describe, expect, it } from "vitest";
import { imageTokens } from "./image-plan";
import { compressPose, LM, type Landmark } from "./metrics";
import { RUBRIC_VOLEA_CORTADA } from "./rubric-volea";
import { toBase64, type StoredSheet } from "./sheets-plan";

import { toCompactEval, forbiddenReference, V3_TRIAL_CAP_USD, type V3Request, type V3Transport } from "./v3-openai";
import { cropPlan } from "./v3-originals";
import { handleV3SolRun, type ProvidedCrop, type SolAnalysis, type SolAuthorization, type SolRunDeps } from "./v3-sol-run";

/** JPEG mínimo con cabecera SOF0 del tamaño indicado; `seed` cambia los bytes (otra imagen). */
const jpeg = (w: number, h: number, seed = 0) => new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, ...Array.from({ length: 24 }, (_, i) => (i * 7 + seed) & 255)]);
function body(): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
  const pts: [number, number, number][] = [[LM.nose, 0.5, 0.25], [LM.lShoulder, 0.44, 0.33], [LM.rShoulder, 0.56, 0.33], [LM.lElbow, 0.4, 0.42], [LM.rElbow, 0.62, 0.42], [LM.lWrist, 0.38, 0.5], [LM.rWrist, 0.66, 0.36], [LM.lHip, 0.46, 0.55], [LM.rHip, 0.54, 0.55], [LM.lKnee, 0.45, 0.7], [LM.rKnee, 0.55, 0.7], [LM.lAnkle, 0.45, 0.85], [LM.rAnkle, 0.56, 0.85]];
  for (const [i, x, y] of pts) lm[i] = { x, y, v: 0.95 };
  return lm;
}
const ID = "11111111-2222-4333-8444-555555555555";
const SHEETS: StoredSheet[] = [{ role: "overview", bytes: jpeg(1120, 1494, 1) }, ...[2, 3, 4].map((s) => ({ role: "slow" as const, bytes: jpeg(1120, 1494, s) }))];
const POSE = compressPose(Array.from({ length: 60 }, (_, i) => ({ t: i / 30, lm: body() })));
const ANALYSIS = (o: Partial<SolAnalysis> = {}): SolAnalysis => ({ id: ID, stroke: "volea_cortada_derecha", laterality: "left", perspectiveDeg: 45, contactT: 1, pose: POSE, video: { w: 2160, h: 3840, duration: 2 }, sheets: SHEETS, ownerId: "u-jose", consentTraining: false, ...o });
const PLAN = cropPlan({ pose: Array.from({ length: 60 }, (_, i) => ({ t: i / 30, lm: body() })), video: { w: 2160, h: 3840, duration: 2 }, impactT: 1, hand: "left", sheets: SHEETS.map(() => ({ w: 1120, h: 1494 })) });
const CROPS = (): ProvidedCrop[] => PLAN.targets.map((t, i) => ({ role: t.role, tObtained: t.tAbs + (t.role.startsWith("ampliación") ? 0.001 : 0.002) + i * 0.0001, dataUrl: `data:image/jpeg;base64,${toBase64(jpeg(t.outW, t.outH, 50 + i))}` }));
const AUTH: SolAuthorization = { id: "auth-1", analysisId: ID, approved: true, approvedBy: "u-jose", until: "2026-12-19T00:00:00Z", model: "gpt-6.2-sol", maxUsdPerStroke: 0.172, prices: { input: 2, output: 10 } };
const NOW = () => new Date("2026-12-18T08:00:00Z");

const count = (r: V3Request) => r.images.reduce((a, i) => a + imageTokens(i.w, i.h), 0) + Math.ceil(new TextEncoder().encode([r.instructions, ...r.text, JSON.stringify(r.schema ?? "")].join("\n")).length / 3) + 12;
const evalJson = JSON.stringify(toCompactEval({ sections: RUBRIC_VOLEA_CORTADA.sections.map((s) => ({ key: s.key, criteria: s.criteria.map((c) => ({ id: c.id, level: 7, status: "seen", clarity: 0.8, frames: ["impacto"], sequence: 3, phaseCovered: true, positives: ["visible"], missingForNext: "x", deficiencies: [], reason: null })) })), deficiencies: [], coherence: 7 }));

function setup(o: { paid?: boolean; superAdmin?: boolean; analysis?: SolAnalysis; auth?: SolAuthorization | null; budget?: number; failEval?: boolean; previous?: number; observation?: { key: string; text: string }; obsAnomaly?: boolean; labTotal?: number; raceStroke?: number } = {}) {
  const sent: V3Request[] = [];
  let counted = 0;
  let auth: SolAuthorization | null = o.auth === undefined ? AUTH : o.auth;
  const used: string[] = [];
  const runs: { id: string; status: string; costUsd?: number; error?: string | null; result?: unknown; planned?: number }[] = [];
  const transport: V3Transport = {
    async countInputTokens(r) {
      counted++;
      return count(r);
    },
    async create(r) {
      sent.push(r);
      if (o.failEval && r.phase === "evaluate") throw Object.assign(new Error("HTTP 500"), { billed: true });
      if (o.obsAnomaly && r.phase === "observe") return { status: "completed", text: "observación", usage: { input: count(r), cached: 0, cacheWrite: count(r), cacheWrite12h: count(r), output: 1500 } };
      return { status: "completed", text: r.phase === "evaluate" ? evalJson : r.phase === "review" ? JSON.stringify({ d: [] }) : "observación", usage: { input: count(r), cached: 0, cacheWrite: 0, output: 1500 } };
    },
  };
  const deps: SolRunDeps = {
    paidExecutionEnabled: o.paid ?? true,
    caller: async () => ({ userId: "u-jose", superAdmin: o.superAdmin ?? true }),
    loadAnalysis: async () => o.analysis ?? ANALYSIS(),
    peekAuthorization: async (id) => (auth && auth.analysisId === id && !used.includes(auth.id) ? auth : null),
    consumeAuthorization: async (aid, _an, planned) => {
      if (!auth || used.includes(aid)) return null;
      used.push(aid);
      runs.push({ id: `run-${runs.length + 1}`, status: "running", planned });
      return { runId: runs.at(-1)!.id };
    },
    finishRun: async (id, p) => {
      Object.assign(runs.find((r) => r.id === id)!, { status: p.status, costUsd: p.costUsd, error: p.error, result: p.result });
    },
    budgetRemainingUsd: async () => o.budget ?? 1,
    // Tras reservar, la fila «en curso» cuenta con su peor caso (como en la base de datos)
    previousSpentUsd: async () => (o.previous ?? 0) + runs.filter((r) => r.status === "running").reduce((a, r) => a + (r.planned ?? 0), 0) + (o.raceStroke && runs.length ? o.raceStroke : 0),
    labTotalSpentUsd: async () => (o.labTotal ?? o.previous ?? 0) + runs.filter((r) => r.status === "running").reduce((a, r) => a + (r.planned ?? 0), 0),
    previousObservation: async (_id, key) => (o.observation && (o.observation.key === "*" || o.observation.key === key) ? o.observation.text : null),
    transport: () => transport,
    now: NOW,
  };
  return { deps, sent, used, runs, counted: () => counted, setAuth: (a: SolAuthorization | null) => (auth = a) };
}
const BODY = (crops = CROPS()) => ({ analysisId: ID, confirmed: true, crops });

describe("evaluación real V3 con recortes (transporte FALSO, sin red)", () => {
  it("bloqueada por defecto: sin el interruptor del servidor no carga nada ni llama", async () => {
    const s = setup({ paid: false });
    const r = await handleV3SolRun(BODY(), s.deps);
    expect(r).toEqual({ status: 403, body: { error: "paid_disabled" } });
    expect(s.counted() + s.sent.length + s.used.length).toBe(0);
  });
  it("solo super_admin, con confirmación expresa", async () => {
    expect((await handleV3SolRun(BODY(), setup({ superAdmin: false }).deps)).status).toBe(403);
    expect((await handleV3SolRun({ ...BODY(), confirmed: undefined }, setup().deps)).body.error).toBe("confirm_required");
  });
  it("privacidad: vídeo de otro jugador sin consentimiento → no se envía nada", async () => {
    const s = setup({ analysis: ANALYSIS({ ownerId: "otro", consentTraining: false }) });
    expect((await handleV3SolRun(BODY(), s.deps)).body.error).toBe("no_consent");
    expect(s.counted() + s.sent.length).toBe(0);
  });
  it("imágenes: tamaño distinto del planificado, fotograma repetido (caso del zurdo), imagen idéntica o sin impacto → rechazo", async () => {
    const bad1 = CROPS();
    bad1[0]!.dataUrl = `data:image/jpeg;base64,${toBase64(jpeg(PLAN.targets[0]!.outW + 2, PLAN.targets[0]!.outH, 9))}`;
    const bad2 = CROPS();
    const a = PLAN.targets.findIndex((t) => t.role === "antes del impacto");
    const b = PLAN.targets.findIndex((t) => t.role === "impacto");
    bad2[a]!.tObtained = 0.982;
    bad2[b]!.tObtained = 0.982;
    const bad3 = CROPS();
    bad3[b]!.dataUrl = bad3[a]!.dataUrl.replace(/.+/, `data:image/jpeg;base64,${toBase64(jpeg(PLAN.targets[b]!.outW, PLAN.targets[b]!.outH, 50 + a))}`);
    const bad4 = CROPS().filter((c) => c.role !== "impacto");
    const bad5 = CROPS();
    bad5[0]!.tObtained += 0.08;
    for (const [crops, text] of [[bad1, "planificado"], [bad2, "no es posterior"], [bad4, "falta el recorte del impacto"], [bad5, "ms del pedido"]] as const) {
      const s = setup();
      const r = await handleV3SolRun(BODY(crops as ProvidedCrop[]), s.deps);
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body.issues)).toContain(text);
      expect(s.sent.length + s.used.length).toBe(0);
    }
    // misma imagen con otro tamaño planificado no es posible: forzamos bytes idénticos entre dos de la misma serie
    const same = CROPS();
    const c1 = PLAN.targets.findIndex((t) => t.role === "espera");
    const c2 = PLAN.targets.findIndex((t) => t.role === "preparación");
    if (PLAN.targets[c1]!.outW === PLAN.targets[c2]!.outW && PLAN.targets[c1]!.outH === PLAN.targets[c2]!.outH) {
      same[c2]!.dataUrl = same[c1]!.dataUrl;
      expect(JSON.stringify((await handleV3SolRun(BODY(same), setup().deps)).body.issues)).toContain("idéntica");
    }
    void bad3;
  });
  it("sin autorización de un solo uso para ESTE análisis → no se cuenta ni se envía nada", async () => {
    for (const auth of [null, { ...AUTH, analysisId: "99999999-2222-4333-8444-555555555555" }]) {
      const s = setup({ auth });
      expect((await handleV3SolRun(BODY(), s.deps)).body.error).toBe("not_authorized");
      expect(s.counted() + s.sent.length).toBe(0);
    }
  });
  it("presupuesto insuficiente → se bloquea antes de consumir la autorización", async () => {
    const s = setup({ budget: 0.05 });
    const r = await handleV3SolRun(BODY(), s.deps);
    expect(r.status).toBe(402);
    expect(s.used.length + s.sent.length).toBe(0);
  });
  it("flujo completo: ≤ 0,172 USD, índice de imágenes con tiempos reales, sin referencias, y la autorización solo vale una vez", async () => {
    const s = setup();
    const r = await handleV3SolRun(BODY(), s.deps);
    expect(r.status).toBe(200);
    expect(r.body.costUsd as number).toBeLessThanOrEqual(V3_TRIAL_CAP_USD);
    expect(s.sent.map((x) => x.phase)).toEqual(["observe", "evaluate"]);
    expect(s.sent[0]!.images.length).toBe(4 + 11);
    expect(s.sent[0]!.text[0]).toContain("tiempos son los REALES del fotograma, respecto al impacto");
    expect(s.sent[0]!.text[0]).toMatch(/impacto · [+−]0,\d{3} s/);
    expect(forbiddenReference(s.sent.flatMap((x) => [x.instructions, ...x.text]))).toBe(null);
    expect(s.runs[0]).toMatchObject({ status: "completed" });
    const again = await handleV3SolRun(BODY(), s.deps);
    expect(again.body.error).toBe("not_authorized");
    expect(s.sent.length).toBe(2);
  });
  it("recortes excluidos (sin fotograma real válido) se permiten y se anotan como ausentes", async () => {
    const s = setup();
    const r = await handleV3SolRun(BODY(CROPS().filter((c) => c.role !== "recuperación" && c.role !== "espera")), s.deps);
    expect(r.status).toBe(200);
    expect(r.body.excluded).toEqual(["espera", "recuperación"]);
    expect(s.sent[0]!.images.length).toBe(4 + 9);
  });
  it("sin reintentos: un fallo cobrado detiene la prueba, se apunta su peor caso y la autorización queda usada", async () => {
    const s = setup({ failEval: true });
    const r = await handleV3SolRun(BODY(), s.deps);
    expect(r.status).toBe(200);
    expect(s.sent.filter((x) => x.phase === "evaluate").length).toBe(1);
    expect(s.runs[0]!.status).toBe("failed");
    expect(s.runs[0]!.costUsd!).toBeLessThanOrEqual(V3_TRIAL_CAP_USD);
    expect(s.used).toEqual(["auth-1"]);
  });
  it("tope ACUMULADO por golpe de 0,30 USD: con 0,12 previos aún cabe (≤ 0,172 por ejecución); con 0,20 previos no, y no se consume nada", async () => {
    const ok = setup({ previous: 0.12 });
    expect((await handleV3SolRun(BODY(), ok.deps)).status).toBe(200);
    const s = setup({ previous: 0.2 });
    const r = await handleV3SolRun(BODY(), s.deps);
    expect(r.status).toBe(409);
    expect(String(r.body.detail)).toContain("ya gastado 0.2");
    expect(s.used.length + s.sent.length).toBe(0);
  });
  it("el tope por EJECUCIÓN sigue siendo 0,172 aunque quede margen acumulado y conjunto", async () => {
    const s = setup();
    await handleV3SolRun(BODY(), s.deps);
    expect(s.runs[0]!.planned!).toBeLessThanOrEqual(V3_TRIAL_CAP_USD);
  });
  it("tope CONJUNTO de 0,60 USD: si no queda margen para el peor caso, se bloquea antes de consumir", async () => {
    const s = setup({ labTotal: 0.55 });
    const r = await handleV3SolRun(BODY(), s.deps);
    expect(r.status).toBe(409);
    expect(String(r.body.detail)).toContain("conjunto restante");
    expect(s.used.length + s.sent.length).toBe(0);
  });
  it("control atómico: si tras reservar otra ejecución simultánea hace superar el tope, se cancela sin llamar", async () => {
    const s = setup({ previous: 0.1, raceStroke: 0.15 });
    const r = await handleV3SolRun(BODY(), s.deps);
    expect(r.status).toBe(409);
    expect(String(r.body.detail)).toContain("tras reservar");
    expect(s.sent.length).toBe(0);
    expect(s.runs[0]).toMatchObject({ status: "failed", costUsd: 0 });
  });
  it("la observación pagada se guarda con su clave y, con entradas idénticas, un nuevo intento la reutiliza sin pagarla", async () => {
    // Como el ensayo real: la observación se paga y la llamada se detiene por una anomalía
    const first = setup({ obsAnomaly: true });
    await handleV3SolRun(BODY(), first.deps);
    const saved = (first.runs[0]!.result as { observation: { key: string; text: string }; costModel: string }).observation;
    expect(saved.text).toBe("observación");
    expect((first.runs[0]!.result as { costModel: string }).costModel).toBe("cache-write-aware-1");
    expect(first.runs[0]!.costUsd).toBeGreaterThan(0);
    // Con una observación anterior de ~0,04 USD (escritura de 30 min) aún caben evaluación y revisión
    const second = setup({ previous: 0.04, observation: saved });
    const r = await handleV3SolRun(BODY(), second.deps);
    expect(r.status).toBe(200);
    expect(r.body.observationReused).toBe(true);
    expect(second.sent.map((x) => x.phase)).toEqual(["evaluate"]);
    // con otras imágenes (otra clave) no se reutiliza
    const other = setup({ observation: { key: "otra", text: "x" } });
    const r2 = await handleV3SolRun(BODY(), other.deps);
    expect(r2.body.observationReused).toBe(false);
  });
});

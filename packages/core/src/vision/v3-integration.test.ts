import { describe, expect, it } from "vitest";
import { imageTokens } from "./image-plan";
import { RUBRIC_VOLEA_CORTADA } from "./rubric-volea";
import { jpegSize, planFromSheets, toBase64, validateSheets, type StoredSheet } from "./sheets-plan";
import { handleV3LabRun, type AuthorizationRow, type LabRunDeps, type LabRunRow, type StoredAnalysisV3 } from "./v3-lab-run";
import { toCompactEval, V3_TRIAL_CAP_USD, type V3Request } from "./v3-openai";
import { COUNT_PARAMS, countBody, openaiResponsesTransport, responsesBody } from "./v3-transport";
import { openaiV3Evaluator } from "./v3-openai";

/** JPEG mínimo con cabecera SOF0 del tamaño indicado (solo para medir, no se descodifica). */
const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, ...Array(24).fill(0)]);
const SHEETS: StoredSheet[] = [{ role: "overview", bytes: jpeg(1120, 1494) }, ...[1, 2, 3].map(() => ({ role: "slow" as const, bytes: jpeg(1120, 1494) }))];
const KEY = "sk-test-NO-REAL-0000";

describe("hojas guardadas: lectura y validación de calidad", () => {
  it("lee el tamaño del JPEG y codifica en base64 sin Buffer", () => {
    expect(jpegSize(jpeg(1120, 1494))).toEqual({ w: 1120, h: 1494 });
    expect(jpegSize(new Uint8Array([1, 2, 3]))).toBe(null);
    expect(toBase64(new Uint8Array([104, 111, 108, 97]))).toBe("aG9sYQ==");
  });
  it("4 hojas válidas: cada fotograma se ve a ~341 px y Q = 0,67; sin recortes inventados", () => {
    const c = validateSheets(SHEETS);
    expect(c.ok).toBe(true);
    expect(c.sheets[0]!.cellSeenH).toBe(341);
    expect(c.quality).toBe(0.67);
    const p = planFromSheets(c);
    expect(p.images.length).toBe(0);
    expect(p.totalTokens).toBe(4 * imageTokens(1120, 1494));
    expect(p.missing.length).toBe(1);
  });
  it("rechaza hojas ilegibles o pequeñas y exige vista general y cámara lenta", () => {
    const c = validateSheets([{ role: "overview", bytes: jpeg(400, 500) }, { role: "slow", bytes: new Uint8Array([0, 1]) }]);
    expect(c.ok).toBe(false);
    expect(c.issues.join(" ")).toContain("demasiado pequeña");
    expect(c.issues.join(" ")).toContain("no es un JPEG");
    expect(c.issues.join(" ")).toContain("cámara lenta");
  });
});

// ---------- Transporte con fetch FALSO ----------
type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
function fakeFetch(answer: (url: string, body: Record<string, unknown>) => { status: number; json: unknown } | Error) {
  const calls: Call[] = [];
  const f = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    calls.push({ url, headers: init.headers, body });
    const a = answer(url, body);
    if (a instanceof Error) throw a;
    return { status: a.status, ok: a.status < 300, json: async () => a.json };
  };
  return { f, calls };
}
const REQ: V3Request = { model: "gpt-6.2-sol", phase: "evaluate", instructions: "inst", text: ["escala"], images: [{ label: "h", w: 1120, h: 1494, dataUrl: "data:image/jpeg;base64,AA" }], schema: { name: "s", schema: { type: "object" } }, maxOutputTokens: 3200, store: false };
const OK = { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "{}" }] }], usage: { input_tokens: 1200, output_tokens: 300, input_tokens_details: { cached_tokens: 0 } } };

describe("transporte del servidor (fetch simulado, sin red)", () => {
  it("petición: caché explícita SIN puntos de corte (sin escrituras), store:false, detalle alto, salida máxima y esquema estricto", () => {
    const b = responsesBody(REQ);
    expect(b.model).toBe("gpt-6.2-sol");
    expect(b.max_output_tokens).toBe(3200);
    expect(b.store).toBe(false);
    expect(JSON.stringify(b.text)).toContain('"strict":true');
    expect(b.prompt_cache_options).toEqual({ mode: "explicit" });
    expect(JSON.stringify(b)).not.toContain("prompt_cache_breakpoint");
    expect(JSON.stringify(b)).toContain('"detail":"high"');
  });
  it("cuenta la entrada con el proveedor y lee texto y consumo de la respuesta", async () => {
    const { f, calls } = fakeFetch((url) => ({ status: 200, json: url.endsWith("/input_tokens") ? { input_tokens: 1234 } : OK }));
    const t = openaiResponsesTransport({ fetch: f, apiKey: () => KEY });
    expect(await t.countInputTokens(REQ)).toBe(1234);
    expect(calls[0]!.body).not.toHaveProperty("max_output_tokens");
    const r = await t.create(REQ);
    expect(r.status).toBe("completed");
    expect(r.text).toBe("{}");
    expect(r.usage).toEqual({ input: 1200, output: 300, cached: 0, cacheWrite: 0, cacheWrite12h: 0 });
  });
  it("el recuento solo lleva parámetros que admite (sin prompt_cache_options, max_output_tokens ni store); la creación sí lleva la caché desactivada", () => {
    const c = countBody(REQ);
    expect(Object.keys(c).every((k) => (COUNT_PARAMS as readonly string[]).includes(k))).toBe(true);
    expect(c).not.toHaveProperty("prompt_cache_options");
    expect(c).not.toHaveProperty("max_output_tokens");
    expect(c).not.toHaveProperty("store");
    expect(Object.keys(c).sort()).toEqual(["input", "instructions", "model", "text"]);
    expect(responsesBody(REQ).prompt_cache_options).toEqual({ mode: "explicit" });
  });
  it("con un fetch que rechaza parámetros no admitidos (como la API real), el recuento funciona y el mismo cuerpo de creación conserva lo suyo", async () => {
    const strict = fakeFetch((url, body) => {
      if (url.endsWith("/input_tokens")) {
        const bad = Object.keys(body).find((k) => !(COUNT_PARAMS as readonly string[]).includes(k));
        return bad ? { status: 400, json: { error: { code: "unknown_parameter" } } } : { status: 200, json: { input_tokens: 4321 } };
      }
      return { status: 200, json: OK };
    });
    const t = openaiResponsesTransport({ fetch: strict.f, apiKey: () => KEY });
    expect(await t.countInputTokens(REQ)).toBe(4321);
    await t.create(REQ);
    expect(strict.calls[1]!.body.prompt_cache_options).toEqual({ mode: "explicit" });
  });
  it("si el recuento falla, el bloqueo indica el motivo SEGURO (código HTTP y de error), sin cuerpos ni claves, y no se envía nada", async () => {
    const bad = fakeFetch((url) => (url.endsWith("/input_tokens") ? { status: 400, json: { error: { code: "unknown_parameter", message: `secreto ${KEY}` } } } : { status: 200, json: OK }));
    const t = openaiResponsesTransport({ fetch: bad.f, apiKey: () => KEY });
    const ev = openaiV3Evaluator({ model: "gpt-6.2-sol", transport: t, authorization: { approved: true, approvedBy: "u", until: "2026-12-31T00:00:00Z", model: "gpt-6.2-sol", maxUsdPerStroke: 0.172, prices: { input: 2, output: 10 } }, now: () => NOW, images: { render: async () => ({ sheets: [{ label: "h", w: 1120, h: 1494, dataUrl: "data:image/jpeg;base64,AA" }], crops: [] }) } });
    const plan = planFromSheets(validateSheets([{ role: "overview", bytes: jpeg(1120, 1494) }, { role: "slow", bytes: jpeg(1120, 1494) }]));
    const e = await ev.preflight!({ images: { ...plan, overviewTokens: imageTokens(1120, 1494), totalTokens: imageTokens(1120, 1494) }, observePrompt: "x", rubric: RUBRIC_VOLEA_CORTADA, rubricText: "y" }).catch((x) => x);
    expect(String(e.message)).toBe("no_input_bound: no se pudo contar la entrada de observe (HTTP 400 unknown_parameter)");
    expect(String(e.message)).not.toContain(KEY);
    expect(bad.calls.filter((c) => !c.url.endsWith("/input_tokens")).length).toBe(0);
  });
  it("sin clave no llama y no se considera gasto", async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, json: OK }));
    const e = await openaiResponsesTransport({ fetch: f, apiKey: () => null }).create(REQ).catch((x) => x);
    expect(e.billed).toBe(false);
    expect(calls.length).toBe(0);
  });
  it("429 no cobrado; 500, red o tiempo agotado se tratan como cobrados; la clave nunca sale en el error", async () => {
    for (const [ans, billed] of [[{ status: 429, json: { error: { code: "rate_limit_exceeded" } } }, false], [{ status: 500, json: null }, true], [new Error("ECONNRESET"), true], [Object.assign(new Error("t"), { name: "TimeoutError" }), true]] as const) {
      const { f } = fakeFetch(() => ans);
      const err = await openaiResponsesTransport({ fetch: f, apiKey: () => KEY }).create(REQ).catch((e) => e);
      expect(err.billed).toBe(billed);
      expect(String(err.message)).not.toContain(KEY);
    }
  });
  it("si el recuento no existe o responde raro, falla (y el adaptador bloqueará)", async () => {
    const { f } = fakeFetch(() => ({ status: 404, json: { error: { code: "not_found" } } }));
    const e1 = await openaiResponsesTransport({ fetch: f, apiKey: () => KEY }).countInputTokens(REQ).catch((x) => x);
    expect(e1.billed).toBe(false);
    const g = fakeFetch(() => ({ status: 200, json: { foo: 1 } }));
    const e2 = await openaiResponsesTransport({ fetch: g.f, apiKey: () => KEY }).countInputTokens(REQ).catch((x) => x);
    expect(String(e2.message)).toContain("recuento");
  });
});

// ---------- Ruta de laboratorio con dependencias simuladas ----------
const NOW = new Date("2026-12-18T01:00:00Z");
const AUTH_ROW: AuthorizationRow = { model: "gpt-6.2-sol", max_usd_per_stroke: 0.172, price_input: 2, price_output: 10, valid_until: "2026-12-20T00:00:00Z", revoked: false, approved_by: "u-jose", created_at: "2026-12-18T00:40:00Z" };
const ANALYSIS = (o: Partial<StoredAnalysisV3> = {}): StoredAnalysisV3 => ({ id: "11111111-2222-4333-8444-555555555555", stroke: "volea_cortada_derecha", laterality: "left", perspectiveDeg: 45, contactT: 1.03, pose: null, video: { w: 2160, h: 3840, duration: 1.5 }, sheets: SHEETS, ...o });
const evalJson = JSON.stringify(toCompactEval({ sections: RUBRIC_VOLEA_CORTADA.sections.map((s) => ({ key: s.key, criteria: s.criteria.map((c) => ({ id: c.id, level: 6, status: "seen", clarity: 0.7, frames: ["c3"], sequence: 2, phaseCovered: true, positives: [], missingForNext: "x", deficiencies: [], reason: null })) })), deficiencies: [], coherence: 6 }));

function deps(o: { auth?: AuthorizationRow | null; superAdmin?: boolean; key?: boolean; analysis?: StoredAnalysisV3; paid?: boolean } = {}) {
  const rows = new Map<string, LabRunRow>();
  const net = fakeFetch((url, body) => {
    if (url.endsWith("/input_tokens")) return { status: 200, json: { input_tokens: 6500 } };
    const isEval = JSON.stringify(body).includes("gnohub_v3_eval");
    return { status: 200, json: { ...OK, output: [{ type: "message", content: [{ type: "output_text", text: isEval ? evalJson : "observación" }] }], usage: { input_tokens: 6400, output_tokens: 1500 } } };
  });
  const d: LabRunDeps & { net: typeof net; rows: typeof rows } = {
    paidExecutionEnabled: o.paid ?? true,
    net,
    rows,
    caller: async () => ({ userId: "u-jose", superAdmin: o.superAdmin ?? true }),
    latestAuthorization: async () => (o.auth === undefined ? AUTH_ROW : o.auth),
    loadAnalysis: async () => o.analysis ?? ANALYSIS(),
    transport: () => (o.key === false ? null : openaiResponsesTransport({ fetch: net.f, apiKey: () => KEY })),
    runs: {
      claim: async (key) => (rows.has(key) ? { claimed: false, row: rows.get(key)! } : (rows.set(key, { status: "running", cost_usd: 0, result: null, error: null }), { claimed: true })),
      reclaimBlocked: async (key) => {
        const r = rows.get(key);
        if (!r || r.status !== "failed" || r.cost_usd !== 0) return false;
        rows.set(key, { ...r, status: "running" });
        return true;
      },
      finish: async (key, p) => void rows.set(key, { status: p.status, cost_usd: p.cost_usd, result: p.result, error: p.error }),
    },
    now: () => NOW,
  };
  return d;
}
const RUN = { action: "run", analysisId: "11111111-2222-4333-8444-555555555555", confirmed: true };

describe("ruta de laboratorio V3 (dependencias simuladas, sin red)", () => {
  it("FASE 1 (pago desactivado): «run» se rechaza incluso a super_admin y «check» no lee autorizaciones ni crea transporte", async () => {
    let authRead = 0;
    let transportMade = 0;
    const d = deps({ paid: false });
    const spy: LabRunDeps = { ...d, latestAuthorization: async () => (authRead++, AUTH_ROW), transport: () => (transportMade++, d.transport()) };
    const run = await handleV3LabRun({ ...RUN, paidExecutionEnabled: true }, spy);
    expect(run.status).toBe(403);
    expect(run.body.error).toBe("paid_disabled");
    const check = await handleV3LabRun({ analysisId: RUN.analysisId }, spy);
    expect(check.body.dataReady).toBe(true);
    expect(check.body.paidExecution).toBe("disabled");
    expect(authRead + transportMade).toBe(0);
    expect(d.net.calls.length).toBe(0);
    expect(d.rows.size).toBe(0);
  });
  it("«check» prepara sin ninguna llamada externa ni gasto", async () => {
    const d = deps();
    const r = await handleV3LabRun({ analysisId: RUN.analysisId }, d);
    expect(r.body.dataReady).toBe(true);
    expect(r.body.paidExecution).toBe("ready");
    expect(r.body.hand).toBe("left");
    expect(d.net.calls.length).toBe(0);
  });
  it("sin autorización guardada en el servidor no se ejecuta, aunque el navegador envíe permisos", async () => {
    const d = deps({ auth: null });
    const r = await handleV3LabRun({ ...RUN, authorization: { approved: true, model: "gpt-6.2-sol", maxUsdPerStroke: 5 }, spendAllowed: true, capUsd: 9, model: "gpt-6.3-astra" }, d);
    expect(r.status).toBe(409);
    expect(d.net.calls.length).toBe(0);
  });
  it("autorización retirada o caducada → bloqueado", async () => {
    for (const a of [{ ...AUTH_ROW, revoked: true }, { ...AUTH_ROW, valid_until: "2026-12-17T00:00:00Z" }]) {
      const d = deps({ auth: a });
      expect((await handleV3LabRun(RUN, d)).status).toBe(409);
      expect(d.net.calls.length).toBe(0);
    }
  });
  it("solo un super_admin ejecuta; sin confirmar, sin clave o con hojas malas, no se llama", async () => {
    expect((await handleV3LabRun(RUN, deps({ superAdmin: false }))).status).toBe(403);
    expect((await handleV3LabRun({ ...RUN, confirmed: undefined }, deps())).status).toBe(400);
    const noKey = deps({ key: false });
    expect((await handleV3LabRun(RUN, noKey)).status).toBe(409);
    const bad = deps({ analysis: ANALYSIS({ sheets: [{ role: "overview", bytes: jpeg(300, 300) }] }) });
    expect((await handleV3LabRun(RUN, bad)).status).toBe(409);
    expect(bad.net.calls.length).toBe(0);
  });
  it("ejecución completa con fetch simulado: tope 0,172 respetado y resultado guardado aparte", async () => {
    const d = deps();
    const r = await handleV3LabRun(RUN, d);
    expect(r.status).toBe(200);
    expect((r.body.result as { status: string }).status).toBe("completed");
    expect(r.body.spentUsd as number).toBeLessThanOrEqual(V3_TRIAL_CAP_USD);
    const sent = d.net.calls.filter((c) => c.url.endsWith("/responses"));
    expect(sent.length).toBe(2);
    expect(JSON.stringify(sent.map((c) => c.body))).not.toMatch(/ChatGPT|8[,.]9|referencia/);
    expect([...d.rows.values()][0]!.status).toBe("completed");
  });
  it("misma petición otra vez → reutiliza sin volver a llamar", async () => {
    const d = deps();
    await handleV3LabRun(RUN, d);
    const n = d.net.calls.length;
    const again = await handleV3LabRun(RUN, d);
    expect(again.body.reused).toBe(true);
    expect(d.net.calls.length).toBe(n);
  });
  it("dos peticiones a la vez → una sola ejecución", async () => {
    const d = deps();
    const [a, b] = await Promise.all([handleV3LabRun(RUN, d), handleV3LabRun(RUN, d)]);
    expect([a.body.reused, b.body.reused].sort()).toEqual([false, true]);
    expect(d.net.calls.filter((c) => c.url.endsWith("/responses")).length).toBe(2);
  });
});

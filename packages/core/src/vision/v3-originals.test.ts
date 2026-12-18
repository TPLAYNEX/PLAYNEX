import { V3_TRIAL_CAP_USD } from "./v3-openai";
import { describe, expect, it } from "vitest";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import { cropPlan, diagnoseCrops, findOriginal, matchesStored, originalAccess, type Extracted, type OriginalLink } from "./v3-originals";

function body(): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
  const pts: [number, number, number][] = [[LM.nose, 0.5, 0.25], [LM.lShoulder, 0.44, 0.33], [LM.rShoulder, 0.56, 0.33], [LM.lElbow, 0.4, 0.42], [LM.rElbow, 0.62, 0.42], [LM.lWrist, 0.38, 0.5], [LM.rWrist, 0.66, 0.36], [LM.lHip, 0.46, 0.55], [LM.rHip, 0.54, 0.55], [LM.lKnee, 0.45, 0.7], [LM.rKnee, 0.55, 0.7], [LM.lAnkle, 0.45, 0.85], [LM.rAnkle, 0.56, 0.85]];
  for (const [i, x, y] of pts) lm[i] = { x, y, v: 0.95 };
  return lm;
}
const pose: PoseFrame[] = Array.from({ length: 60 }, (_, i) => ({ t: i / 30, lm: body() }));
const VIDEO = { w: 2160, h: 3840, duration: 2 };
const SHEETS = Array.from({ length: 4 }, () => ({ w: 1120, h: 1494 }));

describe("vídeo original: localización y privacidad", () => {
  const db: Record<string, OriginalLink> = {
    corr: { analysisId: "corr", reusedFrom: "orig", videoId: "v2", storagePath: null, ownerId: "u1", consentTraining: false },
    orig: { analysisId: "orig", reusedFrom: null, videoId: "v1", storagePath: "u1/v1.mp4", ownerId: "u1", consentTraining: true },
    loopA: { analysisId: "loopA", reusedFrom: "loopB", videoId: "x", storagePath: null, ownerId: "u1", consentTraining: true },
    loopB: { analysisId: "loopB", reusedFrom: "loopA", videoId: "y", storagePath: null, ownerId: "u1", consentTraining: true },
  };
  const load = async (id: string) => db[id] ?? null;
  it("una reevaluación sin vídeo propio usa el original de su análisis de origen", async () => {
    expect(await findOriginal("corr", load)).toEqual({ videoId: "v1", storagePath: "u1/v1.mp4", ownerId: "u1", consentTraining: true, hops: 1 });
  });
  it("sin original (o con ciclos) → null, sin bucles infinitos", async () => {
    expect(await findOriginal("loopA", load)).toBe(null);
    expect(await findOriginal("nada", load)).toBe(null);
  });
  it("solo super_admin; vídeos de otros solo con consentimiento", () => {
    const found = { videoId: "v", storagePath: "u1/v.mp4", ownerId: "u1", consentTraining: false, hops: 0 };
    expect(originalAccess({ superAdmin: false, callerId: "u1", found }).ok).toBe(false);
    expect(originalAccess({ superAdmin: true, callerId: "u1", found }).ok).toBe(true);
    expect(originalAccess({ superAdmin: true, callerId: "u9", found })).toEqual({ ok: false, reason: "no_consent" });
    expect(originalAccess({ superAdmin: true, callerId: "u9", found: { ...found, consentTraining: true } }).ok).toBe(true);
    expect(originalAccess({ superAdmin: true, callerId: "u9", found: null })).toEqual({ ok: false, reason: "no_original" });
  });
  it("correspondencia: dimensiones exactas y duración ± 2 fotogramas", () => {
    expect(matchesStored(VIDEO, { w: 2160, h: 3840, duration: 2.03 }).ok).toBe(true);
    expect(matchesStored(VIDEO, { w: 1080, h: 1920, duration: 2 }).ok).toBe(false);
    expect(matchesStored(VIDEO, { w: 3840, h: 2160, duration: 2 }).ok).toBe(false);
    expect(matchesStored(VIDEO, { w: 2160, h: 3840, duration: 2.5 }).ok).toBe(false);
    expect(matchesStored(VIDEO, { w: 2160, h: 3840, duration: Infinity }).ok).toBe(false);
  });
});

describe("recortes reales: plan y diagnóstico", () => {
  const plan = cropPlan({ pose, video: VIDEO, impactT: 1, hand: "right", sheets: SHEETS });
  const exact = (): Extracted[] => plan.targets.map((t) => ({ role: t.role, tRequested: t.tAbs, tObtained: t.tAbs + 0.01, w: t.outW, h: t.outH, ms: 40 }));
  it("tiempos absolutos alrededor del impacto y tamaños nunca mayores que el recorte original", () => {
    expect(plan.targets.length).toBe(11);
    expect(plan.targets.find((t) => t.role === "impacto")!.tAbs).toBe(1);
    for (const t of plan.targets) {
      expect(t.outW).toBeLessThanOrEqual(t.box.w);
      expect(t.outH).toBeLessThanOrEqual(t.box.h);
    }
  });
  it("todo correcto → utilizable, con tokens de hojas + recortes y coste estimado dentro del tope", () => {
    const d = diagnoseCrops(plan, exact());
    expect(d.ok).toBe(true);
    expect(d.usable).toBe(11);
    expect(d.tokens.total).toBe(d.tokens.sheets + d.tokens.crops);
    expect(d.estimate.ok && d.estimate.worstUsd).toBeLessThanOrEqual(V3_TRIAL_CAP_USD);
    expect(d.totalMs).toBe(440);
  });
  it("dos recortes con el MISMO fotograma real (caso del zurdo) → el segundo se excluye", () => {
    const got = exact();
    const a = plan.targets.findIndex((t) => t.role === "antes del impacto");
    const b = plan.targets.findIndex((t) => t.role === "impacto");
    got[a] = { ...got[a]!, tObtained: 0.982 };
    got[b] = { ...got[b]!, tObtained: 0.982 };
    const d = diagnoseCrops(plan, got);
    expect(d.crops[a]!.usable).toBe(true);
    expect(d.crops[b]!.issue).toBe("repite el fotograma anterior");
    expect(d.crops[a]!.relS).toBe(-0.018);
  });
  it("fotograma lejos del pedido, tamaño distinto o ampliado → no se usa ni cuenta en el coste", () => {
    const got = exact();
    got[0] = { ...got[0]!, tObtained: got[0]!.tRequested + 0.05 };
    got[1] = { ...got[1]!, w: got[1]!.w + 10 };
    const d = diagnoseCrops(plan, got.slice(0, 10));
    expect(d.ok).toBe(false);
    expect(d.usable).toBe(8);
    expect(d.crops[0]!.issue).toContain("ms del pedido");
    expect(d.crops[1]!.issue).toContain("tamaño");
    expect(d.crops[10]!.issue).toBe("no extraído");
    expect(d.tokens.crops).toBeLessThan(diagnoseCrops(plan, exact()).tokens.crops);
  });
});

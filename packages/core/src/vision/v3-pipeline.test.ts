import { describe, expect, it } from "vitest";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import { RUBRIC_VOLEA_CORTADA, rubricText } from "./rubric-volea";
import { memoryStore, runV3, simulatedEvaluator, v3Key, type V3Evaluator, type V3Input } from "./v3-pipeline";

function body(): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
  const pts: [number, number, number][] = [[LM.nose, 0.5, 0.25], [LM.lShoulder, 0.44, 0.33], [LM.rShoulder, 0.56, 0.33], [LM.lElbow, 0.4, 0.42], [LM.rElbow, 0.62, 0.42], [LM.lWrist, 0.38, 0.5], [LM.rWrist, 0.66, 0.36], [LM.lHip, 0.46, 0.55], [LM.rHip, 0.54, 0.55], [LM.lKnee, 0.45, 0.7], [LM.rKnee, 0.55, 0.7], [LM.lAnkle, 0.45, 0.85], [LM.rAnkle, 0.56, 0.85]];
  for (const [i, x, y] of pts) lm[i] = { x, y, v: 0.95 };
  return lm;
}
const pose: PoseFrame[] = Array.from({ length: 46 }, (_, i) => ({ t: i / 30, lm: body() }));
const input = (o: Partial<V3Input> = {}): V3Input => ({ analysisId: "a1", stroke: "volea_cortada_derecha", hand: "right", perspectiveDeg: 45, videoW: 2160, videoH: 3840, duration: 1.52, impactT: 1.03, pose, overviewSheets: [{ w: 1120, h: 1494 }, { w: 1120, h: 1494 }], model: "gpt-6.2-sol", ...o });

describe("flujo V3 de laboratorio (simulación sin coste)", () => {
  it("conecta imágenes, escala, evaluación, validación, coste y resultado; todo marcado como simulación", async () => {
    const r = await runV3(input(), simulatedEvaluator({ level: 7, clarity: 0.8 }), { store: memoryStore(), spendAllowed: false });
    expect(r.status).toBe("completed");
    if (r.status !== "completed") return;
    expect(r.simulated).toBe(true);
    expect(r.images.count).toBe(13);
    expect(r.calls.map((c) => c.name)).toEqual(["observación", "evaluación"]);
    expect(r.score!.score100).toBe(70);
    expect(r.withinReservation).toBe(true);
    expect(r.costUsd).toBeGreaterThan(0);
  });

  it("con GPT-6.3 Astra y las 13 imágenes se bloquea ANTES de cualquier llamada", async () => {
    const ev = simulatedEvaluator({ level: 7, clarity: 0.8 });
    const r = await runV3(input({ model: "gpt-6.3-astra" }), ev, { store: memoryStore(), spendAllowed: true });
    expect(r.status).toBe("blocked");
    expect(ev.calls).toBe(0);
  });

  it("un evaluador real no gasta sin permiso explícito", async () => {
    const real: V3Evaluator = { ...simulatedEvaluator({ level: 7, clarity: 0.8 }), simulated: false };
    const r = await runV3(input(), real, { store: memoryStore(), spendAllowed: false });
    expect(r.status === "blocked" && r.reason).toBe("spend_not_authorized");
  });

  it("concurrencia: dos peticiones iguales a la vez comparten UN solo trabajo", async () => {
    const ev = simulatedEvaluator({ level: 7, clarity: 0.8, delayMs: 20 });
    const store = memoryStore();
    const [a, b] = await Promise.all([runV3(input(), ev, { store, spendAllowed: false }), runV3(input(), ev, { store, spendAllowed: false })]);
    expect(a).toBe(b);
    expect(ev.calls).toBe(2);
  });

  it("reutiliza solo con entradas y versiones idénticas", async () => {
    const ev = simulatedEvaluator({ level: 7, clarity: 0.8 });
    const store = memoryStore();
    await runV3(input(), ev, { store, spendAllowed: false });
    await runV3(input(), ev, { store, spendAllowed: false });
    expect(ev.calls).toBe(2);
    await runV3(input({ stroke: "volea_cortada_reves" }), ev, { store, spendAllowed: false });
    expect(ev.calls).toBe(4);
    expect(v3Key(input(), RUBRIC_VOLEA_CORTADA)).not.toBe(v3Key(input({ perspectiveDeg: 90 }), RUBRIC_VOLEA_CORTADA));
    expect(v3Key(input(), RUBRIC_VOLEA_CORTADA)).not.toBe(v3Key(input(), { ...RUBRIC_VOLEA_CORTADA, version: "otra" }));
  });

  it("reintentos: un error no cobrado se reintenta; uno cobrado detiene el trabajo y no se guarda", async () => {
    const ok = await runV3(input(), simulatedEvaluator({ level: 7, clarity: 0.8, failFirst: "unbilled" }), { store: memoryStore(), spendAllowed: false });
    expect(ok.status).toBe("completed");
    const store = memoryStore();
    const bad = await runV3(input(), simulatedEvaluator({ level: 7, clarity: 0.8, failFirst: "billed" }), { store, spendAllowed: false });
    expect(bad.status).toBe("failed");
    expect(store.results.size).toBe(0);
  });

  it("evidencia débil → revisión obligatoria (una llamada más) y el coste sigue dentro de la reserva", async () => {
    const r = await runV3(input(), simulatedEvaluator({ level: 9, clarity: 0.9, scenario: "weak_evidence" }), { store: memoryStore(), spendAllowed: false });
    expect(r.status === "completed" && r.calls.map((c) => c.name)).toContain("revisión de evidencias");
    expect(r.status === "completed" && r.reviews.length).toBeGreaterThan(0);
    expect(r.status === "completed" && r.withinReservation).toBe(true);
  });

  it("impacto oculto → sin nota global", async () => {
    const r = await runV3(input(), simulatedEvaluator({ level: 8, clarity: 0.8, scenario: "impact_hidden" }), { store: memoryStore(), spendAllowed: false });
    expect(r.status === "completed" && r.score!.status).toBe("none");
  });

  it("golpe sin escala V3 o sin esqueleto → bloqueado, sin llamadas", async () => {
    const ev = simulatedEvaluator({ level: 7, clarity: 0.8 });
    expect((await runV3(input({ stroke: "bandeja" }), ev, { store: memoryStore(), spendAllowed: false })).status).toBe("blocked");
    expect((await runV3(input({ pose: pose.map((f) => ({ ...f, lm: null })) }), ev, { store: memoryStore(), spendAllowed: false })).status).toBe("blocked");
    expect(ev.calls).toBe(0);
  });

  it("la escala vale para derecha y revés (solo cambian las notas del lado)", () => {
    expect(rubricText(RUBRIC_VOLEA_CORTADA, "forehand")).toContain("Derecha:");
    expect(rubricText(RUBRIC_VOLEA_CORTADA, "backhand")).toContain("Revés:");
  });
});

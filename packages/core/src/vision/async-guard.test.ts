import { describe, expect, it } from "vitest";
import { Cancelled, deadline, StepFailed, TimedOut, visualCorrelation, visualVerdict, waitEvent, withTimeout } from "./async-guard";
import { resolveFrames } from "./frame-resolve";

describe("esperas con límite y cancelación (nunca colgadas)", () => {
  it("llega el evento → continúa", async () => {
    const t = new EventTarget();
    const p = waitEvent(t, ["loadedmetadata"], { timeoutMs: 500, step: "cargar" });
    t.dispatchEvent(new Event("loadedmetadata"));
    expect((await p).type).toBe("loadedmetadata");
  });
  it("no llega (Safari sin descargar el vídeo) → tiempo agotado con el paso", async () => {
    const e = await waitEvent(new EventTarget(), ["loadeddata"], { timeoutMs: 20, step: "descodificar" }).catch((x) => x);
    expect(e).toBeInstanceOf(TimedOut);
    expect(e.step).toBe("descodificar");
  });
  it("error del vídeo → falla al momento", async () => {
    const t = new EventTarget();
    const p = waitEvent(t, ["seeked"], { timeoutMs: 500, step: "buscar", fail: ["error"] });
    t.dispatchEvent(new Event("error"));
    expect(await p.catch((x) => x)).toBeInstanceOf(StepFailed);
  });
  it("cancelar → se detiene enseguida, también si ya estaba cancelado", async () => {
    const ac = new AbortController();
    const p = waitEvent(new EventTarget(), ["seeked"], { timeoutMs: 5000, step: "buscar", signal: ac.signal });
    ac.abort();
    expect(await p.catch((x) => x)).toBeInstanceOf(Cancelled);
    expect(await waitEvent(new EventTarget(), ["x"], { timeoutMs: 5000, step: "y", signal: ac.signal }).catch((x) => x)).toBeInstanceOf(Cancelled);
  });
  it("una promesa que nunca acaba (p. ej. play() en iPhone) tiene límite", async () => {
    expect(await withTimeout(new Promise(() => {}), 20, "reproducir").catch((x) => x)).toBeInstanceOf(TimedOut);
    expect(await withTimeout(Promise.resolve(7), 50, "x")).toBe(7);
  });
  it("límite total: reparte el tiempo que queda y corta al agotarse", () => {
    let now = 0;
    const d = deadline(1000, () => now);
    expect(d.guard("a", 400)).toBe(400);
    now = 800;
    expect(d.guard("b", 400)).toBe(200);
    now = 1000;
    expect(() => d.guard("c", 400)).toThrow("límite total");
  });
});

describe("correspondencia visual del vídeo local con la imagen del impacto guardada", () => {
  const img = (f: (i: number) => number, n = 24 * 42) => Array.from({ length: n }, (_, i) => f(i));
  const base = img((i) => (i * 37) % 255);
  it("misma imagen (aunque cambie brillo/contraste) → coincide", () => {
    expect(visualVerdict(visualCorrelation(base, base.map((x) => x * 0.8 + 20))).ok).toBe(true);
  });
  it("otra escena → no coincide y bloquea; imagen plana → no se puede afirmar", () => {
    expect(visualVerdict(visualCorrelation(base, img((i) => (i * 91 + 13) % 251))).ok).toBe(false);
    expect(visualVerdict(visualCorrelation(base, img(() => 128))).ok).toBe(false);
    expect(visualVerdict(null).reason).toContain("no se pudo comparar");
  });
});

describe("recorte en el momento de elegir el fotograma (sin segunda búsqueda)", () => {
  it("onChosen se llama con el vídeo aún en el fotograma elegido, una vez por imagen válida", async () => {
    let at = -1;
    const seen: [string, number, number][] = [];
    const probe = async (s: number) => ((at = s), { mediaTime: Math.floor(s * 30) / 30, hash: String(Math.floor(s * 30)) });
    const r = await resolveFrames([{ role: "a", tAbs: 0.5 }, { role: "b", tAbs: 0.6 }], probe, { onChosen: async (t, f) => void seen.push([t.role, f.seekS!, at]) });
    expect(seen.map((x) => x[0])).toEqual(["a", "b"]);
    for (const [, seekS, pos] of seen) expect(pos).toBe(seekS);
    expect(r.every((x) => x.excluded === null)).toBe(true);
  });
});

describe("vigilancia de inactividad y avisos de fotograma obsoletos", () => {
  it("una extracción que progresa no se corta aunque supere el tiempo; sin progreso, sí", async () => {
    const { idleWatch } = await import("./async-guard");
    let now = 0;
    const w = idleWatch(1000, () => now);
    for (let i = 0; i < 10; i++) {
      now += 900;
      expect(w.guard("paso", 5000)).toBeGreaterThan(0);
      w.touch();
    }
    now += 1001;
    expect(() => w.guard("paso", 5000)).toThrow("sin progreso");
  });
  it("descarta el aviso de una búsqueda anterior o de un fotograma imposible (p. ej. pedido 0,930 y llega 0,798)", async () => {
    const { isFreshFrame } = await import("./async-guard");
    expect(isFreshFrame({ gen: 3, currentGen: 3, mediaTime: 0.9, seekS: 0.93 })).toBe(true);
    expect(isFreshFrame({ gen: 2, currentGen: 3, mediaTime: 0.9, seekS: 0.93 })).toBe(false);
    expect(isFreshFrame({ gen: 3, currentGen: 3, mediaTime: 0.798, seekS: 0.93, maxBackS: 0.1 })).toBe(false);
    expect(isFreshFrame({ gen: 3, currentGen: 3, mediaTime: 0.967, seekS: 0.93 })).toBe(false);
  });
});

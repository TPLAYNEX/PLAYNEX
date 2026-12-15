import { describe, expect, it } from "vitest";
import { LM, levelFrames, levelFromLine, type Landmark, type PoseFrame } from "./metrics";
import { dataWeight } from "./methodology";
import { checkPositions, contactMetrics, contactMetricsAll, decompressPose, detectStroke, findContact, findContacts, frameAt, NOT_DETECTABLE, STROKE_CODES, STROKE_FAMILIES, strokeCategory, timeline } from "./strokes";
import { compressPose } from "./metrics";

/**
 * Jugador de espaldas (su derecha = derecha de la imagen), quieto o desplazándose,
 * cuya muñeca derecha va de `from` a `to` alrededor de t = 1 s (impacto en `to`).
 */
function swing(opts: { to: { x: number; y: number }; from: { x: number; y: number }; elbow?: { x: number; y: number }; move?: number; follow?: { x: number; y: number } }): PoseFrame[] {
  const frames: PoseFrame[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 10;
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0.95 }));
    const dx = (opts.move ?? 0) * t;
    const set = (k: number, x: number, y: number) => (lm[k] = { x: x + dx, y, v: 0.95 });
    set(LM.nose, 0.5, 0.25);
    set(LM.lShoulder, 0.44, 0.35);
    set(LM.rShoulder, 0.56, 0.35);
    set(LM.lHip, 0.46, 0.55);
    set(LM.rHip, 0.54, 0.55);
    set(LM.lKnee, 0.45, 0.7);
    set(LM.rKnee, 0.55, 0.7);
    set(LM.lAnkle, 0.44, 0.85);
    set(LM.rAnkle, 0.56, 0.85);
    set(LM.lElbow, 0.4, 0.45);
    set(LM.lWrist, 0.4, 0.55);
    // Muñeca derecha: quieta en `from`, impacto rápido en t = 1, y final en `follow`
    const w = t < 0.9 ? opts.from : t <= 1.0 ? opts.to : (opts.follow ?? opts.to);
    set(LM.rWrist, w.x, w.y);
    const el = opts.elbow ?? { x: (0.56 + w.x) / 2, y: (0.35 + w.y) / 2 };
    set(LM.rElbow, el.x, el.y);
    frames.push({ t, lm });
  }
  return frames;
}

const size = { width: 1000, height: 1000 };

describe("golpes", () => {
  it("encuentra el impacto en el pico de velocidad de la muñeca", () => {
    const c = findContact(swing({ from: { x: 0.3, y: 0.6 }, to: { x: 0.75, y: 0.5 } }), 1000, 1000);
    expect(c?.arm).toBe("right");
    expect(c?.t).toBeCloseTo(0.9, 1);
  });

  it("derecha: impacto a la altura de la cintura en el lado del brazo, con recorrido largo", () => {
    const d = detectStroke(swing({ from: { x: 0.2, y: 0.6 }, to: { x: 0.8, y: 0.5 } }), size);
    expect(d.stroke).toBe("derecha_plana");
    expect(d.confidence).toBeGreaterThan(0);
    expect(d.confidence).toBeLessThanOrEqual(0.6);
  });

  it("revés: impacto cruzado al otro lado del cuerpo", () => {
    expect(detectStroke(swing({ from: { x: 0.85, y: 0.6 }, to: { x: 0.25, y: 0.5 } }), size).stroke).toBe("reves_plano");
  });

  it("volea: recorrido corto delante del cuerpo", () => {
    expect(detectStroke(swing({ from: { x: 0.62, y: 0.42 }, to: { x: 0.72, y: 0.4 }, follow: { x: 0.72, y: 0.4 } }), size).stroke).toBe("volea_cortada_derecha");
  });

  it("remate: brazo estirado muy por encima de la cabeza", () => {
    const d = detectStroke(swing({ from: { x: 0.6, y: 0.3 }, to: { x: 0.58, y: 0.08 }, elbow: { x: 0.57, y: 0.21 } }), size);
    expect(d.stroke).toBe("remate_plano");
    expect(d.candidates).toContain("bandeja");
  });

  it("bandeja: por encima de la cabeza con el codo flexionado", () => {
    expect(detectStroke(swing({ from: { x: 0.65, y: 0.3 }, to: { x: 0.6, y: 0.2 }, elbow: { x: 0.66, y: 0.27 } }), size).stroke).toBe("bandeja");
  });

  it("saque: impacto bajo con los pies quietos", () => {
    expect(detectStroke(swing({ from: { x: 0.4, y: 0.7 }, to: { x: 0.7, y: 0.65 } }), size).stroke).toBe("saque");
  });

  it("sin golpe: no inventa nada", () => {
    const d = detectStroke(swing({ from: { x: 0.6, y: 0.5 }, to: { x: 0.61, y: 0.5 } }), size);
    expect(d.stroke).toBeNull();
    expect(d.reason).toBe("no_swing");
  });

  it("de lado no se distingue derecha de revés: lo dice en vez de adivinar", () => {
    const frames = swing({ from: { x: 0.2, y: 0.6 }, to: { x: 0.8, y: 0.5 } }).map((f) => {
      const lm = f.lm!.map((p) => ({ ...p }));
      lm[LM.lShoulder] = { x: 0.5, y: 0.35, v: 0.95 };
      lm[LM.rShoulder] = { x: 0.51, y: 0.35, v: 0.95 };
      return { t: f.t, lm };
    });
    const d = detectStroke(frames, size);
    expect(d.stroke).toBeNull();
    expect(d.reason).toBe("side_unknown");
    expect(d.candidates.slice(0, 2)).toEqual(["derecha_plana", "reves_plano"]);
  });

  it("posición en el impacto y comparación con la guía", () => {
    const frames = swing({ from: { x: 0.2, y: 0.6 }, to: { x: 0.8, y: 0.5 } });
    const c = findContact(frames, 1000, 1000);
    const ms = contactMetrics(frames, c, { ...size, view: "back" });
    const h = ms.find((m) => m.code === "contact_height")!;
    expect(h.value).toBeLessThan(0);
    expect(ms.find((m) => m.code === "contact_elbow_angle")!.kind).toBe("estimated");
    const checks = checkPositions(
      [
        { phase: "Impacto", cue: "Altura de cintura", metric: "contact_height", min: -1.2, max: 0 },
        { phase: "Impacto", cue: "Muy alto", metric: "contact_height", min: 0.5 },
        { phase: "Preparación", cue: "Gira hombros" },
        { phase: "Impacto", cue: "Sin dato", metric: "no_existe" },
      ],
      ms,
    );
    expect(checks.map((x) => x.status)).toEqual(["ok", "improve", "info", "not_evaluable"]);
    expect(contactMetrics(frames, null, { ...size, view: "side" }).every((m) => m.kind === "not_evaluable")).toBe(true);
  });

  it("familias de golpes", () => {
    expect(strokeCategory("vibora")).toBe("attack");
    expect(strokeCategory("globo_rapido_reves")).toBe("defense");
    expect(strokeCategory("doble_pared_cerrada_reves")).toBe("defense");
    expect(strokeCategory("gancho")).toBe("transition");
    expect(strokeCategory("resto")).toBeNull();
    expect(STROKE_CODES).toHaveLength(36);
    expect(NOT_DETECTABLE).toContain("chiquita_reves");
  });

  it("recupera el esqueleto guardado", () => {
    const frames = swing({ from: { x: 0.2, y: 0.6 }, to: { x: 0.8, y: 0.5 } });
    const back = decompressPose(compressPose(frames));
    expect(back).toHaveLength(frames.length);
    expect(frameAt(back, 0.92)!.lm![LM.rWrist]!.x).toBeCloseTo(0.8, 2);
  });
});

describe("vídeo completo", () => {
  /** Tres golpes de derecha a t = 1, 3 y 5 s (el jugador se ve todo el rato). */
  function three(): PoseFrame[] {
    const base = swing({ from: { x: 0.2, y: 0.6 }, to: { x: 0.8, y: 0.5 } })[0]!.lm!;
    const hits = [1, 3, 5];
    const frames: PoseFrame[] = [];
    for (let i = 0; i <= 65; i++) {
      const t = i / 10;
      // Muñeca: golpe rápido en cada impacto y vuelta lenta (1 s) a la posición de partida
      let k = 0;
      for (const h of hits) {
        if (t >= h && t < h + 1) k = Math.max(k, 1 - (t - h));
      }
      const lm = base.map((p) => ({ ...p }));
      lm[LM.rWrist] = { x: 0.2 + 0.6 * k, y: 0.6 - 0.1 * k, v: 0.95 };
      lm[LM.rElbow] = { x: (0.56 + lm[LM.rWrist]!.x) / 2, y: (0.35 + lm[LM.rWrist]!.y) / 2, v: 0.95 };
      frames.push({ t, lm });
    }
    return frames;
  }

  it("encuentra todos los golpes", () => {
    const cs = findContacts(three(), 1000, 1000);
    expect(cs.length).toBe(3);
    expect(cs.map((c) => Math.round(c.t))).toEqual([1, 3, 5]);
  });

  it("media de la posición de todos los golpes", () => {
    const frames = three();
    const ms = contactMetricsAll(frames, findContacts(frames, 1000, 1000), { ...size, view: "side" });
    const h = ms.find((m) => m.code === "contact_height")!;
    expect(h.frames).toBe(3);
    expect(h.note!.startsWith("Media de 3 golpes")).toBe(true);
  });

  it("segundo a segundo", () => {
    const frames = three();
    const tl = timeline(frames, findContacts(frames, 1000, 1000), 1000, 1000);
    expect(tl.length).toBe(7);
    expect(tl.reduce((a, s) => a + s.hits, 0)).toBe(3);
    expect(tl[0]!.visible).toBe(1);
    expect(tl[0]!.knee).toBeGreaterThan(-1);
  });
});

describe("ajustes de la evaluación", () => {
  it("endereza una toma torcida", () => {
    const f: PoseFrame[] = [{ t: 0, lm: [{ x: 0.75, y: 0.5, v: 1 }] }];
    const out = levelFrames(f, 90, 1000, 1000);
    expect(out[0]!.lm![0]!.x).toBeCloseTo(0.5, 3);
    expect(out[0]!.lm![0]!.y).toBeCloseTo(0.75, 3);
    expect(levelFromLine({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 1000, 1000)).toBe(0);
    // Línea del fondo inclinada 5° hacia abajo a la derecha → girar −5°
    const y2 = 0.5 + 0.8 * Math.tan((5 * Math.PI) / 180);
    expect(levelFromLine({ x: 0.1, y: 0.5 }, { x: 0.9, y: y2 }, 1000, 1000)).toBe(-5);
    expect(levelFromLine({ x: 0.9, y: y2 }, { x: 0.1, y: 0.5 }, 1000, 1000)).toBe(-5);
  });
  it("lo estimado apenas cuenta frente a lo medido", () => {
    expect(dataWeight({ kind: "measured", confidence: 0.1 })).toBe(1);
    expect(dataWeight({ kind: "estimated", confidence: 1 })).toBe(0.15);
    expect(dataWeight({ kind: "estimated", confidence: 0.5 })).toBe(0.1);
    expect(dataWeight({ kind: "estimated", confidence: 0 })).toBe(0.05);
  });
  it("las familias del inicio reúnen todos los golpes, cada uno una vez", () => {
    const all = STROKE_FAMILIES.flatMap((f) => f.strokes);
    expect(all.length).toBe(STROKE_CODES.length);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...STROKE_CODES].sort());
  });
});

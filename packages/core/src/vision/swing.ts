/**
 * PuntoLab Vision · movimiento del golpe.
 * Para cada golpe del vídeo se analizan sus fases alrededor del impacto:
 *  preparación (desde que la muñeca está más atrasada hasta el impacto), velocidad en el impacto,
 *  amplitud del gesto, terminación (recorrido después del impacto) y transferencia del peso
 *  (desplazamiento de la cadera hacia el golpe). Se da la media de todos los golpes.
 * Todo en «largos de tronco» para que no dependa de la distancia a la cámara.
 */
import { dist, mean, mid, type Point } from "./geometry";
import { LM, type Landmark, type Metric, type PoseFrame } from "./metrics";
import type { Contact } from "./strokes";

type Full = { t: number; lm: Landmark[] };
const MIN_VIS = 0.5;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const BEFORE = 1.0;
const AFTER = 0.6;

function around(frames: PoseFrame[], c: Contact, w: number) {
  return frames.filter((f) => f.lm && Math.abs(f.t - c.t) <= Math.max(BEFORE, AFTER) && f.t >= c.t - BEFORE && f.t <= c.t + AFTER && (f.lm[w]?.v ?? 0) >= MIN_VIS) as Full[];
}

export type SwingPhase = { preparation: number | null; speed: number; amplitude: number; follow: number; transfer: number | null; chain: number | null };

/** Fases de un golpe. */
export function swingOf(frames: PoseFrame[], c: Contact, width: number, height: number): SwingPhase | null {
  const w = c.arm === "left" ? LM.lWrist : LM.rWrist;
  const win = around(frames, c, w);
  const at = frames[c.index] as Full | undefined;
  if (!at?.lm || win.length < 2) return null;
  const P = (f: Full, i: number): Point => ({ x: f.lm[i]!.x * width, y: f.lm[i]!.y * height });
  const torso = dist(mid(P(at, LM.lShoulder), P(at, LM.rShoulder)), mid(P(at, LM.lHip), P(at, LM.rHip)));
  if (!(torso > 0)) return null;
  const hit = P(at, w);
  const before = win.filter((f) => f.t <= c.t);
  const after = win.filter((f) => f.t >= c.t);
  const path = (fs: Full[]) => fs.slice(1).reduce((a, f, k) => a + dist(P(fs[k]!, w), P(f, w)), 0) / torso;
  // Preparación: el punto más alejado del impacto antes de golpear (la muñeca «atrás»)
  let far: Full | null = null;
  let farD = 0;
  for (const f of before) {
    const d = dist(P(f, w), hit);
    if (d > farD) {
      far = f;
      farD = d;
    }
  }
  // Transferencia: la cadera se mueve hacia el lado del golpe (sentido de la muñeca en el impacto)
  const hipAt = (f: Full) => mid(P(f, LM.lHip), P(f, LM.rHip));
  const first = before[0];
  const dir = far ? Math.sign(hit.x - P(far, w).x) || 1 : 1;
  const transfer = first && first !== at ? ((hipAt(at).x - hipAt(first).x) * dir) / torso : null;
  return {
    chain: chainOf(frames, c, width, height),
    preparation: far && far !== at ? round(c.t - far.t, 2) : null,
    speed: c.peakSpeed,
    amplitude: round(path(win), 2),
    follow: round(path(after), 2),
    transfer: transfer === null ? null : round(transfer, 2),
  };
}

/**
 * Cadena cinética: en un buen golpe se activan las articulaciones de dentro afuera y en orden
 * (cadera → tronco/hombros → codo → muñeca). Se mira cuándo alcanza su velocidad máxima cada una
 * en el segundo anterior al impacto y qué parte de las 3 parejas va en orden. 0–100 %.
 */
export function chainOf(frames: PoseFrame[], c: Contact, width: number, height: number): number | null {
  const s = c.arm === "left" ? LM.lShoulder : LM.rShoulder;
  const e = c.arm === "left" ? LM.lElbow : LM.rElbow;
  const w = c.arm === "left" ? LM.lWrist : LM.rWrist;
  const win = frames.filter((f) => f.lm && f.t >= c.t - 0.8 && f.t <= c.t + 0.05) as Full[];
  if (win.length < 3) return null;
  const P = (f: Full, i: number): Point => ({ x: f.lm[i]!.x * width, y: f.lm[i]!.y * height });
  const joints: ((f: Full) => Point)[] = [
    (f) => mid(P(f, LM.lHip), P(f, LM.rHip)),
    (f) => mid(P(f, LM.lShoulder), P(f, LM.rShoulder)),
    (f) => P(f, e),
    (f) => P(f, w),
  ];
  const visible = (f: Full) => [LM.lHip, LM.rHip, LM.lShoulder, LM.rShoulder, s, e, w].every((i) => (f.lm[i]?.v ?? 0) >= MIN_VIS);
  const ok = win.filter(visible);
  if (ok.length < 3) return null;
  const peaks = joints.map((J) => {
    let best = -1;
    let bestT = c.t;
    for (let k = 1; k < ok.length; k++) {
      const dt = ok[k]!.t - ok[k - 1]!.t;
      if (dt <= 0) continue;
      const v = dist(J(ok[k]!), J(ok[k - 1]!)) / dt;
      if (v > best) {
        best = v;
        bestT = ok[k]!.t;
      }
    }
    return bestT;
  });
  const inOrder = [0, 1, 2].filter((i) => peaks[i]! <= peaks[i + 1]!).length;
  return round((inOrder / 3) * 100, 0);
}

/** Medidas del movimiento del golpe: media de todos los golpes del vídeo. */
export function swingMetrics(frames: PoseFrame[], contacts: Contact[], width: number, height: number): Metric[] {
  const phases = contacts.map((c) => swingOf(frames, c, width, height)).filter((x): x is SwingPhase => Boolean(x));
  const n = phases.length;
  const note = n > 1 ? `Media de ${n} golpes` : undefined;
  const conf = round(Math.min(1, n / 3) * 0.8, 3);
  const m = (code: string, unit: string, values: (number | null)[], kind: Metric["kind"] = "estimated"): Metric => {
    const vs = values.filter((v): v is number => v !== null && Number.isFinite(v));
    return vs.length
      ? { code, value: round(mean(vs), 2), unit, kind, confidence: conf, frames: vs.length, note }
      : { code, value: null, unit, kind: "not_evaluable", confidence: 0, frames: 0, note: "No se ha encontrado ningún golpe en el vídeo" };
  };
  return [
    m("swing_preparation_s", "s", phases.map((p) => p.preparation), "measured"),
    m("swing_speed", "×/s", phases.map((p) => p.speed)),
    m("swing_amplitude", "×", phases.map((p) => p.amplitude)),
    m("swing_follow", "×", phases.map((p) => p.follow)),
    m("swing_transfer", "×", phases.map((p) => p.transfer)),
    m("swing_chain", "%", phases.map((p) => p.chain)),
  ];
}

/** Trayectoria de la muñeca que golpea alrededor del impacto (para dibujarla). t relativo al impacto. */
export function wristPath(frames: PoseFrame[], c: Contact): { t: number; x: number; y: number }[] {
  const w = c.arm === "left" ? LM.lWrist : LM.rWrist;
  return around(frames, c, w).map((f) => ({ t: round(f.t - c.t, 2), x: round(f.lm[w]!.x, 3), y: round(f.lm[w]!.y, 3) }));
}

export type PositionSummary = { ok: number; improve: number; score: number | null };

/** Nota de la posición biomecánica: proporción de puntos medibles que están «Bien», de 0 a 10. */
export function positionScore(checks: { status: "ok" | "improve" | "not_evaluable" | "info" }[]): PositionSummary {
  const ok = checks.filter((c) => c.status === "ok").length;
  const improve = checks.filter((c) => c.status === "improve").length;
  return { ok, improve, score: ok + improve ? round((ok / (ok + improve)) * 10, 1) : null };
}

/** Peso de la posición biomecánica en la nota del golpe cuando el entrenador decide incluirla. */
export const POSITION_SHARE = 0.4;

/**
 * Nota del golpe: la evaluación del vídeo con la metodología y, si se incluye, la posición
 * biomecánica (60 % / 40 %). Si solo hay una de las dos, es esa.
 */
export function strokeScore(base: number | null, position: number | null, includePosition: boolean): number | null {
  if (!includePosition || position === null) return base;
  if (base === null) return position;
  return round(base * (1 - POSITION_SHARE) + position * POSITION_SHARE, 2);
}

/** Rúbrica de la nota del golpe (0–10). */
export type ScoreBand = "improve" | "acceptable" | "good" | "pro";
export const SCORE_BANDS: { band: ScoreBand; from: number; to: number }[] = [
  { band: "improve", from: 1, to: 4 }, // muy mejorable (rojo)
  { band: "acceptable", from: 5, to: 6 }, // aceptable (naranja)
  { band: "good", from: 7, to: 8 }, // bueno (amarillo)
  { band: "pro", from: 9, to: 10 }, // profesional (verde)
];

/** Franja de la rúbrica de una nota: menos de 5, de 5 a menos de 7, de 7 a menos de 9, y 9 o más. */
export function scoreBand(score: number | null): ScoreBand | null {
  if (score === null || !Number.isFinite(score)) return null;
  if (score < 5) return "improve";
  if (score < 7) return "acceptable";
  if (score < 9) return "good";
  return "pro";
}

/**
 * Peso de cada ángulo en la evaluación conjunta: la toma de lado es la que mejor muestra el golpe
 * y cuenta el doble; espaldas y frente la complementan.
 */
export const VIEW_WEIGHT: Record<string, number> = { side: 2, back: 1, front: 1 };

/**
 * Las tomas de espaldas y de frente COMPLEMENTAN a la de lado: para cada medida se hace la media
 * de las tomas que la tienen (las medidas pesan el doble que las estimadas, cada una según su
 * fiabilidad y según el peso de su ángulo, si se da). Lo que solo se ve desde un ángulo sale de ese ángulo.
 */
export function mergeTakeMetrics(takes: Metric[][], takeWeights?: number[]): Metric[] {
  const codes = [...new Set(takes.flat().map((m) => m.code))];
  return codes.map((code) => {
    const tw = new Map<Metric, number>();
    takes.forEach((ms, i) => {
      const m = ms.find((x) => x.code === code);
      if (m) tw.set(m, takeWeights?.[i] ?? 1);
    });
    const all = [...tw.keys()];
    const valid = all.filter((m) => m.value !== null && m.kind !== "not_evaluable");
    if (!valid.length) return all[0]!;
    const w = (m: Metric) => (m.kind === "measured" ? 2 : 1) * Math.max(0.05, m.confidence) * (tw.get(m) ?? 1);
    const ws = valid.reduce((a, m) => a + w(m), 0);
    return {
      ...valid[0]!,
      value: round(valid.reduce((a, m) => a + m.value! * w(m), 0) / ws, 2),
      kind: valid.some((m) => m.kind === "measured") ? "measured" : "estimated",
      confidence: round(Math.max(...valid.map((m) => m.confidence)), 3),
      frames: valid.reduce((a, m) => a + m.frames, 0),
      note: valid.length > 1 ? `Media de ${valid.length} tomas` : valid[0]!.note,
    };
  });
}

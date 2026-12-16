/**
 * PuntoLab Vision · captura del golpe en dos pasos:
 *  1. MOVIMIENTO: dónde y cuándo se mueve algo en el vídeo (diferencia entre fotogramas). Así se sabe
 *     en qué momento está el golpe y en qué zona de la imagen está el jugador.
 *  2. CUERPO: solo en ese momento y en esa zona (recortada, para que el jugador se vea más grande), el
 *     detector de postura busca las articulaciones: muñecas, codos, hombros, cadera, rodillas y tobillos.
 * Si no se ve al jugador o falta alguna de esas articulaciones, el vídeo NO es válido: no se evalúa y
 * se pide repetirlo.
 * También deduce el ángulo de la cámara (de lado, de frente o desde atrás) y el lado del golpe
 * (derecha o revés) según la mano con la que se juega.
 */
import { LM, type CameraView, type Landmark, type PoseFrame } from "./metrics";
import { STROKE_CODES, type Contact, type Stroke } from "./strokes";

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// 1. Movimiento ------------------------------------------------------------------------------------

/** Momento del golpe: el tramo con más movimiento (pico ± margen). null si casi no hay movimiento. */
export function motionWindow(
  energy: { t: number; e: number }[],
  opts: { before?: number; after?: number; duration: number; minEnergy?: number },
): { start: number; end: number; peak: number } | null {
  if (energy.length < 3) return null;
  // Suavizado (media de 3) para que un parpadeo de la imagen no cuente como golpe
  const sm = energy.map((p, i) => ({ t: p.t, raw: p.e, e: ((energy[i - 1]?.e ?? p.e) + p.e + (energy[i + 1]?.e ?? p.e)) / 3 }));
  const best = sm.reduce((a, b) => (b.e > a.e + 1e-9 || (Math.abs(b.e - a.e) <= 1e-9 && b.raw > a.raw) ? b : a));
  if (best.e < (opts.minEnergy ?? 0.004)) return null;
  const before = opts.before ?? 2;
  const after = opts.after ?? 1.5;
  return { start: round(Math.max(0, best.t - before)), end: round(Math.min(opts.duration, best.t + after)), peak: round(best.t) };
}

/**
 * Zona del jugador: el rectángulo (0–1) de las celdas con movimiento, ampliado para que quepa el
 * cuerpo entero (más hacia abajo y arriba que a los lados). Si ocupa casi todo, la imagen completa.
 */
export function motionBox(grid: number[], cols: number, rows: number): { x: number; y: number; w: number; h: number } {
  const full = { x: 0, y: 0, w: 1, h: 1 };
  const max = Math.max(0, ...grid);
  if (!(max > 0)) return full;
  let x0 = cols, y0 = rows, x1 = -1, y1 = -1;
  grid.forEach((g, i) => {
    if (g < max * 0.25) return;
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    x0 = Math.min(x0, cx); x1 = Math.max(x1, cx);
    y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
  });
  if (x1 < 0) return full;
  let x = x0 / cols, y = y0 / rows, w = (x1 - x0 + 1) / cols, h = (y1 - y0 + 1) / rows;
  // Margen: el movimiento suele estar en brazos y pala; el cuerpo entero necesita más alto que ancho
  const mx = Math.max(w * 0.6, 0.12);
  const my = Math.max(h * 0.9, 0.25);
  x -= mx; w += 2 * mx; y -= my; h += 2 * my;
  x = Math.max(0, x); y = Math.max(0, y); w = Math.min(1 - x, w); h = Math.min(1 - y, h);
  if (w * h > 0.6) return full;
  return { x: round(x, 3), y: round(y, 3), w: round(w, 3), h: round(h, 3) };
}

// 2. Cuerpo ----------------------------------------------------------------------------------------

/** Articulaciones que tienen que verse para que el vídeo sea válido. */
export const REQUIRED_JOINTS = {
  wrists: [LM.lWrist, LM.rWrist],
  elbows: [LM.lElbow, LM.rElbow],
  shoulders: [LM.lShoulder, LM.rShoulder],
  hips: [LM.lHip, LM.rHip],
  knees: [LM.lKnee, LM.rKnee],
  ankles: [LM.lAnkle, LM.rAnkle],
} as const;
export type JointGroup = keyof typeof REQUIRED_JOINTS;

export type BodyCheck = { valid: boolean; playerSeen: boolean; missing: JointGroup[]; seenShare: number };

/**
 * ¿Se ve bien el cuerpo alrededor del golpe? Se mira ±0,6 s del impacto (o todo el tramo si no hay
 * impacto). El jugador tiene que verse en al menos la mitad de los fotogramas, y cada grupo de
 * articulaciones (al menos un lado) en al menos el 60 % de ellos.
 */
export function checkBody(frames: PoseFrame[], contact: Contact | null, minVis = 0.5): BodyCheck {
  const near = contact ? frames.filter((f) => Math.abs(f.t - contact.t) <= 0.6) : frames;
  if (!near.length) return { valid: false, playerSeen: false, missing: [], seenShare: 0 };
  const seen = near.filter((f) => f.lm);
  const seenShare = round(seen.length / near.length);
  if (seenShare < 0.5) return { valid: false, playerSeen: false, missing: [], seenShare };
  const v = (lm: Landmark[], i: number) => lm[i]?.v ?? 0;
  const missing = (Object.keys(REQUIRED_JOINTS) as JointGroup[]).filter((g) => {
    const [a, b] = REQUIRED_JOINTS[g];
    const ok = seen.filter((f) => Math.max(v(f.lm!, a), v(f.lm!, b)) >= minVis).length;
    return ok / seen.length < 0.6;
  });
  return { valid: missing.length === 0, playerSeen: true, missing, seenShare };
}

/** Suaviza un poco las posiciones (media con el fotograma anterior y el siguiente) para quitar temblor. */
export function smoothFrames(frames: PoseFrame[]): PoseFrame[] {
  return frames.map((f, i) => {
    if (!f.lm) return f;
    const a = frames[i - 1]?.lm;
    const b = frames[i + 1]?.lm;
    return {
      t: f.t,
      lm: f.lm.map((p, k) => {
        const ns = [p, a?.[k], b?.[k]].filter((q): q is Landmark => Boolean(q && q.v >= 0.3));
        if (ns.length < 2) return p;
        return { x: ns.reduce((s, q) => s + q.x, 0) / ns.length, y: ns.reduce((s, q) => s + q.y, 0) / ns.length, v: p.v };
      }),
    };
  });
}

// Ángulo de la cámara y lado del golpe (con las posiciones en 3D, en metros) -------------------------

type W = number[][]; // 33 puntos [x, y, z, visibilidad]; z: más pequeño = más cerca de la cámara

/** De lado, de frente o desde atrás, según cómo se ven los hombros y hacia dónde mira la cara. */
export function guessView(world: (W | null)[]): CameraView {
  let side = 0, front = 0, back = 0;
  for (const w of world) {
    const ls = w?.[LM.lShoulder], rs = w?.[LM.rShoulder], nose = w?.[LM.nose];
    if (!ls || !rs || !nose) continue;
    const dx = Math.abs(rs[0]! - ls[0]!);
    const dz = Math.abs(rs[2]! - ls[2]!);
    if (dz > dx * 1.2) side++;
    else if (nose[2]! < (ls[2]! + rs[2]!) / 2) front++;
    else back++;
  }
  if (!side && !front && !back) return "side";
  return side >= front && side >= back ? "side" : front >= back ? "front" : "back";
}

/**
 * Derecha o revés. La mano de la pala es la del brazo que golpea (diestro = derecha, zurdo = izquierda).
 * Derecha: la pala va por el lado de esa mano (diestro → lado derecho; zurdo → lado izquierdo).
 * Revés: al contrario. Se mira en 3D (sirve para cualquier ángulo de cámara), en el impacto.
 */
export function strokeSide(w: W | null, arm: "left" | "right"): "forehand" | "backhand" | null {
  const ls = w?.[LM.lShoulder], rs = w?.[LM.rShoulder];
  const wr = w?.[arm === "left" ? LM.lWrist : LM.rWrist];
  if (!ls || !rs || !wr) return null;
  // Eje de los hombros (de izquierda a derecha del jugador) y posición de la muñeca sobre ese eje
  const ax = [rs[0]! - ls[0]!, rs[2]! - ls[2]!];
  const len = Math.hypot(ax[0]!, ax[1]!);
  if (!(len > 0.05)) return null;
  const mid = [(ls[0]! + rs[0]!) / 2, (ls[2]! + rs[2]!) / 2];
  const along = ((wr[0]! - mid[0]!) * ax[0]! + (wr[2]! - mid[1]!) * ax[1]!) / len; // >0: lado derecho del jugador
  if (Math.abs(along) < 0.05) return null; // justo delante del cuerpo: no se sabe
  const right = along > 0;
  return (arm === "right") === right ? "forehand" : "backhand";
}

/** ¿Golpea por encima de la cabeza? (remate, bandeja, víbora, rulo, gancho). */
export function overheadContact(frame: PoseFrame | undefined, arm: "left" | "right"): boolean | null {
  const lm = frame?.lm;
  const wr = lm?.[arm === "left" ? LM.lWrist : LM.rWrist];
  const nose = lm?.[LM.nose];
  if (!wr || !nose || wr.v < 0.5) return null;
  return wr.y < nose.y; // en la imagen, y crece hacia abajo
}

/** El mismo golpe del otro lado (derecha ↔ revés), si existe. */
export function otherSide(stroke: Stroke): Stroke | null {
  const swaps: [RegExp, string][] = [
    [/derecha_plana/, "reves_plano"], [/reves_plano/, "derecha_plana"],
    [/derecha_liftada/, "reves_liftado"], [/reves_liftado/, "derecha_liftada"],
    [/_derecha$/, "_reves"], [/_reves$/, "_derecha"],
  ];
  for (const [re, to] of swaps) {
    if (re.test(stroke)) {
      const s = stroke.replace(re, to);
      return STROKE_CODES.includes(s) ? s : null;
    }
  }
  return null;
}

/** Corrige el lado de un golpe detectado (derecha/revés) con el lado visto en 3D. */
export function withSide(stroke: Stroke | null, side: "forehand" | "backhand" | null): Stroke | null {
  if (!stroke || !side) return stroke;
  const isBack = /reves/.test(stroke);
  const isFore = /derecha/.test(stroke);
  if ((side === "forehand" && isBack) || (side === "backhand" && isFore)) return otherSide(stroke) ?? stroke;
  return stroke;
}

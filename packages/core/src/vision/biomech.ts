/**
 * GNOHUB · motor de MEDICIÓN y motor BIOMECÁNICO (validación funcional).
 *
 * Separación de responsabilidades:
 *  - Motor de medición (aquí, determinista): filtra el esqueleto, normaliza por las proporciones del
 *    jugador, segmenta las fases y calcula variables. Cada valor sale con su tipo: medido (2D de la
 *    imagen), estimado (aproximación, p. ej. la muñeca en lugar de la pala) o no evaluable.
 *  - Motor biomecánico (aquí, determinista): compara cada variable con su rango PREFERENTE y de
 *    TOLERANCIA teniendo en cuenta el margen de incertidumbre, comprueba la coordinación temporal y
 *    aplica reglas multivariable (un error solo se confirma con varias evidencias). Puntúa por familia
 *    y da una confianza SEPARADA de la puntuación. Sin variables esenciales, no hay nota global.
 *  - Base de conocimiento (en la base de datos, versionada): rangos, tolerancias, márgenes,
 *    ponderaciones, familias, secuencias y reglas por golpe. Se cambian sin reprogramar.
 *  - Modelo generativo (fuera de aquí): solo explica; nunca sustituye a estas mediciones.
 *
 * Todos los ángulos son proyecciones 2D de una cámara (no 3D validado). Los rangos de la base de
 * conocimiento v0.1 son hipótesis provisionales pendientes de validación experimental.
 */
import { angleAt, leanFromVertical, type Point } from "./geometry";
import { LM, type Landmark, type PoseFrame } from "./metrics";
import type { Contact } from "./strokes";
import { OBSERVABILITY, perspectiveFactor, type Observability, type Perspective } from "./capture-plan";

export const BIOMECH_ENGINE_VERSION = "gnohub-biomech-0.1.0";

// Configuración (base de conocimiento) ----------------------------------------------------------

export type BiomechPhase = "preparation" | "load" | "backswing" | "acceleration" | "impact" | "finish";
export type BiomechFamily = "explosive" | "rotational" | "ascending" | "stabilizing" | "damping" | "displacement";
export type BiomechVar =
  | "knee_flex_load"
  | "elbow_flex_backswing"
  | "elbow_flex_contact"
  | "racket_path_deg"
  | "arm_elevation_backswing"
  | "trunk_lean_contact"
  | "racket_height_ratio";
export const BIOMECH_VARS: readonly BiomechVar[] = [
  "knee_flex_load", "elbow_flex_backswing", "elbow_flex_contact", "racket_path_deg", "arm_elevation_backswing", "trunk_lean_contact", "racket_height_ratio",
];

export type VariableSpec = {
  code: BiomechVar;
  phase: BiomechPhase;
  /** Intervalo preferente (provisional mientras status ≠ validated). */
  preferred: [number, number];
  /** Intervalo de tolerancia; null = pendiente de calibrar (no se inventa). */
  tolerance?: [number, number] | null;
  /** ¿Sin esta variable no se puede dar nota global? */
  essential?: boolean;
};
export type ScoreWeights = { chain: number; impact: number; ranges: number; prep: number; finish: number };
export type SequenceStep = { segment: SequenceSegment; window: [number, number]; peak: number };
export type SequenceSegment = "legs" | "pelvis" | "trunk" | "shoulder" | "elbow" | "racket";
export type StrokeSpec = {
  family: BiomechFamily;
  weightsGroup: string;
  variables: VariableSpec[];
  sequence?: SequenceStep[];
  /** Amplitud de armado esperada (descriptiva): «muy reducida», «moderada»… */
  backswing?: string;
};
export type RuleSignal =
  | "knee_low"
  | "no_leg_extension"
  | "arm_dependence"
  | "late_impact"
  | "short_backswing"
  | "instability"
  | "abrupt_finish"
  | "poor_coordination"
  | "racket_path_flat";
export type RuleSpec = { code: string; label: string; signals: RuleSignal[]; minEvidence: number; correction: string; families?: BiomechFamily[] };
export type BiomechConfig = {
  version: string;
  status: "provisional" | "validated";
  /** Margen de incertidumbre de cada variable (± en sus unidades). */
  margins: Partial<Record<BiomechVar, number>>;
  weights: Record<string, ScoreWeights>;
  strokes: Record<string, StrokeSpec>;
  rules: RuleSpec[];
  /** Umbrales de las señales (provisionales). */
  thresholds: {
    armDependenceRatio: number;
    shortBackswingArm: number;
    instabilityLeg: number;
    poorCoordination: number;
    legExtensionDeg: number;
    abruptFinishS: number;
  };
};

export const DEFAULT_THRESHOLDS: BiomechConfig["thresholds"] = {
  armDependenceRatio: 0.15,
  shortBackswingArm: 0.6,
  instabilityLeg: 0.12,
  poorCoordination: 50,
  legExtensionDeg: 5,
  abruptFinishS: 0.08,
};

// Motor de medición ------------------------------------------------------------------------------

type Px = Point & { v: number };
const px = (lm: Landmark[] | null, i: number, w: number, h: number): Px | null => {
  const p = lm?.[i];
  return p ? { x: p.x * w, y: p.y * h, v: p.v } : null;
};
const vis = (...ps: (Px | null)[]) => ps.every((p) => p && p.v >= 0.5);
const midP = (a: Px, b: Px): Px => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * Filtro temporal «One Euro» (Casiez et al., 2012): suaviza mucho cuando el punto se mueve despacio
 * (quita el temblor) y poco cuando se mueve rápido (no borra el golpe). Por punto y coordenada.
 */
export function oneEuroFilter(frames: PoseFrame[], opts: { minCutoff?: number; beta?: number; dCutoff?: number } = {}): PoseFrame[] {
  const minCutoff = opts.minCutoff ?? 1.2;
  const beta = opts.beta ?? 0.05;
  const dCutoff = opts.dCutoff ?? 1.0;
  const alpha = (cutoff: number, dt: number) => {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  };
  const state = new Map<string, { x: number; dx: number; t: number }>();
  const step = (key: string, value: number, t: number) => {
    const s = state.get(key);
    if (!s) {
      state.set(key, { x: value, dx: 0, t });
      return value;
    }
    const dt = Math.max(1e-3, t - s.t);
    const dx = (value - s.x) / dt;
    const edx = s.dx + alpha(dCutoff, dt) * (dx - s.dx);
    const cutoff = minCutoff + beta * Math.abs(edx);
    const x = s.x + alpha(cutoff, dt) * (value - s.x);
    state.set(key, { x, dx: edx, t });
    return x;
  };
  return frames.map((f) => {
    if (!f.lm) return f;
    return {
      t: f.t,
      lm: f.lm.map((p, k) => {
        if (!p || p.v < 0.3) return p;
        // Coordenadas normalizadas: se escala ×1000 para que beta tenga sentido en «unidades de imagen»
        return { x: step(`${k}x`, p.x * 1000, f.t) / 1000, y: step(`${k}y`, p.y * 1000, f.t) / 1000, v: p.v };
      }),
    };
  });
}

/** Proporciones del jugador (mediana del vídeo), en píxeles, para normalizar. */
export type BodyScale = { shoulderWidth: number | null; armLength: number | null; legLength: number | null; stature: number | null };

export function bodyScale(frames: PoseFrame[], w: number, h: number): BodyScale {
  const sw: number[] = [];
  const arm: number[] = [];
  const leg: number[] = [];
  const stat: number[] = [];
  const d = (a: Px, b: Px) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const f of frames) {
    const g = (i: number) => px(f.lm, i, w, h);
    const ls = g(LM.lShoulder), rs = g(LM.rShoulder), le = g(LM.lElbow), re = g(LM.rElbow), lw = g(LM.lWrist), rw = g(LM.rWrist);
    const lh = g(LM.lHip), rh = g(LM.rHip), lk = g(LM.lKnee), rk = g(LM.rKnee), la = g(LM.lAnkle), ra = g(LM.rAnkle), nose = g(LM.nose);
    if (vis(ls, rs)) sw.push(d(ls!, rs!));
    if (vis(ls, le, lw)) arm.push(d(ls!, le!) + d(le!, lw!));
    if (vis(rs, re, rw)) arm.push(d(rs!, re!) + d(re!, rw!));
    if (vis(lh, lk, la)) leg.push(d(lh!, lk!) + d(lk!, la!));
    if (vis(rh, rk, ra)) leg.push(d(rh!, rk!) + d(rk!, ra!));
    // Estatura aproximada: de la nariz a los tobillos (≈ 93 % de la estatura). Estimación.
    if (vis(nose, la, ra)) stat.push(Math.abs(midP(la!, ra!).y - nose!.y) / 0.93);
  }
  // La anchura de hombros proyectada cambia con el giro: se usa un percentil alto
  const p80 = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.8)]! : null);
  return { shoulderWidth: p80(sw), armLength: median(arm), legLength: median(leg), stature: median(stat) };
}

/** Velocidad (normalizada por la longitud del brazo, por segundo) de un punto a lo largo del tiempo. */
function speedSeries(frames: PoseFrame[], idx: (lm: Landmark[]) => Px | null, norm: number): (number | null)[] {
  const out: (number | null)[] = frames.map(() => null);
  for (let i = 1; i < frames.length - 1; i++) {
    const a = frames[i - 1]!, b = frames[i + 1]!;
    const pa = a.lm ? idx(a.lm) : null, pb = b.lm ? idx(b.lm) : null;
    if (!pa || !pb || pa.v < 0.5 || pb.v < 0.5) continue;
    const dt = b.t - a.t;
    if (dt <= 0) continue;
    out[i] = Math.hypot(pb.x - pa.x, pb.y - pa.y) / norm / dt;
  }
  return out;
}

export type PhaseTimes = {
  preparation: number;
  load: number | null;
  backswing: number | null;
  acceleration: number | null;
  impact: number;
  finish: number | null;
  /** Cómo se ha decidido cada fase (para el modo de validación). */
  method: Record<string, string>;
};

/**
 * Fases del gesto a partir del esqueleto (impacto ESTIMADO = pico de velocidad de la muñeca):
 * aceleración = desde que la muñeca supera el 25 % de su pico antes del impacto; armado = el final del
 * armado justo antes de acelerar; carga = máxima flexión de rodillas antes de acelerar; terminación =
 * cuando la muñeca baja del 20 % de su pico después del impacto.
 */
export function segmentPhases(frames: PoseFrame[], contact: Contact, w: number, h: number, scale: BodyScale): PhaseTimes {
  const norm = scale.armLength ?? Math.max(w, h) * 0.3;
  const wi = contact.arm === "left" ? LM.lWrist : LM.rWrist;
  const sp = speedSeries(frames, (lm) => px(lm, wi, w, h), norm);
  const peak = sp[contact.index] ?? Math.max(0, ...sp.filter((x): x is number => x !== null));
  let acc: number | null = null;
  for (let i = contact.index; i >= 0 && contact.t - frames[i]!.t <= 1.2; i--) {
    const v = sp[i];
    if (v !== null && v !== undefined && v < peak * 0.25) {
      acc = frames[i]!.t;
      break;
    }
  }
  let fin: number | null = null;
  for (let i = contact.index + 1; i < frames.length; i++) {
    const v = sp[i];
    if (v !== null && v !== undefined && v < peak * 0.2) {
      fin = frames[i]!.t;
      break;
    }
  }
  // Carga: máxima flexión de rodillas antes de acelerar (o del impacto)
  const until = acc ?? contact.t;
  let load: number | null = null;
  let best = -1;
  for (const f of frames) {
    if (f.t > until || until - f.t > 1.5) continue;
    const k = kneeFlexion(f, w, h);
    if (k !== null && k > best) {
      best = k;
      load = f.t;
    }
  }
  return {
    preparation: frames[0]?.t ?? 0,
    load,
    backswing: acc,
    acceleration: acc,
    impact: contact.t,
    finish: fin,
    method: {
      impact: "pico de velocidad de la muñeca (estimado, no confirmado)",
      acceleration: "la muñeca supera el 25 % de su velocidad máxima antes del impacto",
      backswing: "final del armado = inicio de la aceleración",
      load: "máxima flexión de rodillas antes de acelerar",
      finish: "la muñeca baja del 20 % de su velocidad máxima tras el impacto",
    },
  };
}

/** Flexión de rodilla (0° = pierna estirada) de la pierna más flexionada visible. */
function kneeFlexion(f: PoseFrame, w: number, h: number): number | null {
  const g = (i: number) => px(f.lm, i, w, h);
  const vals: number[] = [];
  const l = [g(LM.lHip), g(LM.lKnee), g(LM.lAnkle)] as const;
  const r = [g(LM.rHip), g(LM.rKnee), g(LM.rAnkle)] as const;
  if (vis(...l)) vals.push(180 - angleAt(l[0]!, l[1]!, l[2]!));
  if (vis(...r)) vals.push(180 - angleAt(r[0]!, r[1]!, r[2]!));
  return vals.length ? Math.max(...vals) : null;
}

const frameAt = (frames: PoseFrame[], t: number | null) => {
  if (t === null || !frames.length) return null;
  let best = 0;
  frames.forEach((f, i) => {
    if (Math.abs(f.t - t) < Math.abs(frames[best]!.t - t)) best = i;
  });
  return { frame: frames[best]!, index: best };
};

export type MeasuredValue = {
  code: BiomechVar | string;
  value: number | null;
  unit: string;
  /** measured = calculado del esqueleto (2D); estimated = aproximación; not_evaluable = sin datos fiables. */
  kind: "measured" | "estimated" | "not_evaluable";
  phase: BiomechPhase;
  t: number | null;
  frame: number | null;
  note: string;
};

export type Coordination = {
  /** Pico de velocidad de cada segmento, en % de la ventana aceleración (0 %) → impacto (100 %). */
  peaks: Partial<Record<SequenceSegment, number>>;
  /** Pares en orden próximo-distal / pares comparados (0–100); null si no hay datos. */
  orderScore: number | null;
  /** Velocidad máxima del tronco respecto a la de la muñeca (participación del cuerpo). */
  trunkToWrist: number | null;
};

export type Measurement = {
  engine: string;
  arm: "left" | "right";
  fps: number;
  scale: BodyScale;
  phases: PhaseTimes;
  values: MeasuredValue[];
  normalized: {
    footSeparationShoulders: number | null;
    wristBodyArm: number | null;
    backswingPathArm: number | null;
    pelvisOscillationLeg: number | null;
    /** Grados que se estiran las rodillas de la carga al impacto (participación de piernas). */
    kneeExtensionDeg: number | null;
  };
  coordination: Coordination;
  /** Parte de los fotogramas del golpe con las articulaciones clave visibles (0–1). */
  visibility: number;
};

/**
 * Motor de medición: del esqueleto (ya validado) a variables con su tipo, fase, instante y fotograma.
 * No calcula nada que no se pueda medir con fiabilidad (p. ej. la altura de la pala sin detectar la
 * pala ni calibrar → no evaluable).
 */
export function measureStroke(raw: PoseFrame[], contact: Contact, w: number, h: number): Measurement {
  const frames = oneEuroFilter(raw);
  const scale = bodyScale(frames, w, h);
  const phases = segmentPhases(frames, contact, w, h, scale);
  const arm = contact.arm;
  const S = arm === "left" ? LM.lShoulder : LM.rShoulder;
  const E = arm === "left" ? LM.lElbow : LM.rElbow;
  const W = arm === "left" ? LM.lWrist : LM.rWrist;
  const Hh = arm === "left" ? LM.lHip : LM.rHip;
  const values: MeasuredValue[] = [];
  const nf = (code: BiomechVar, phase: BiomechPhase, note: string, unit = "°"): MeasuredValue => ({ code, value: null, unit, kind: "not_evaluable", phase, t: null, frame: null, note });

  // Rodilla en carga
  const fl = frameAt(frames, phases.load);
  const knee = fl ? kneeFlexion(fl.frame, w, h) : null;
  values.push(knee !== null ? { code: "knee_flex_load", value: r1(knee), unit: "°", kind: "measured", phase: "load", t: fl!.frame.t, frame: fl!.index, note: "flexión de rodilla (0° = estirada), proyección 2D" } : nf("knee_flex_load", "load", "rodillas no visibles en la carga"));

  // Codo en el armado y en el contacto estimado
  const elbowAt = (t: number | null, code: BiomechVar, phase: BiomechPhase, label: string) => {
    const fr = frameAt(frames, t);
    const g = (i: number) => (fr ? px(fr.frame.lm, i, w, h) : null);
    const s = g(S), e = g(E), wr = g(W);
    values.push(fr && vis(s, e, wr) ? { code, value: r1(180 - angleAt(s!, e!, wr!)), unit: "°", kind: "measured", phase, t: fr.frame.t, frame: fr.index, note: `flexión del codo ${label} (0° = estirado), proyección 2D` } : nf(code, phase, `codo no visible ${label}`));
  };
  elbowAt(phases.backswing, "elbow_flex_backswing", "backswing", "en el armado");
  elbowAt(phases.impact, "elbow_flex_contact", "impact", "en el contacto estimado");

  // Elevación del brazo en el armado (ángulo tronco-brazo; 0° = brazo al costado). No es rotación.
  {
    const fr = frameAt(frames, phases.backswing);
    const g = (i: number) => (fr ? px(fr.frame.lm, i, w, h) : null);
    const s = g(S), e = g(E), hip = g(Hh);
    values.push(fr && vis(s, e, hip) ? { code: "arm_elevation_backswing", value: r1(angleAt(e!, s!, hip!)), unit: "°", kind: "measured", phase: "backswing", t: fr.frame.t, frame: fr.index, note: "elevación del brazo respecto al tronco (no mide la rotación del hombro), 2D" } : nf("arm_elevation_backswing", "backswing", "hombro, codo o cadera no visibles en el armado"));
  }

  // Trayectoria de la pala: ESTIMADA con la muñeca (sin detector de pala), 0° = horizontal, + arriba
  {
    const a = frameAt(frames, phases.impact - 0.1);
    const b = frameAt(frames, phases.impact + 0.03);
    const pa = a ? px(a.frame.lm, W, w, h) : null;
    const pb = b ? px(b.frame.lm, W, w, h) : null;
    if (a && b && pa && pb && vis(pa, pb) && Math.hypot(pb.x - pa.x, pb.y - pa.y) > 2) {
      const deg = (Math.atan2(pa.y - pb.y, Math.abs(pb.x - pa.x)) * 180) / Math.PI;
      values.push({ code: "racket_path_deg", value: r1(deg), unit: "°", kind: "estimated", phase: "acceleration", t: phases.impact, frame: b.index, note: "dirección de la MUÑECA justo antes del impacto (aproxima la de la pala; sin detector de pala)" });
    } else values.push(nf("racket_path_deg", "acceleration", "muñeca no visible antes del impacto"));
  }

  // Tronco en el contacto (0° = vertical)
  {
    const fr = frameAt(frames, phases.impact);
    const g = (i: number) => (fr ? px(fr.frame.lm, i, w, h) : null);
    const ls = g(LM.lShoulder), rs = g(LM.rShoulder), lh = g(LM.lHip), rh = g(LM.rHip);
    values.push(fr && vis(ls, rs, lh, rh) ? { code: "trunk_lean_contact", value: r1(leanFromVertical(midP(lh!, rh!), midP(ls!, rs!))), unit: "°", kind: "measured", phase: "impact", t: fr.frame.t, frame: fr.index, note: "inclinación del tronco (0° = vertical), 2D" } : nf("trunk_lean_contact", "impact", "tronco no visible en el contacto"));
  }

  // Altura de la pala / estatura: necesita detectar la pala y calibrar → no evaluable hoy
  values.push(nf("racket_height_ratio", "impact", "requiere detector de pala y calibración (no disponible todavía)", ""));

  // Normalizadas
  const fi = frameAt(frames, phases.impact);
  const g = (i: number) => (fi ? px(fi.frame.lm, i, w, h) : null);
  const la = g(LM.lAnkle), ra = g(LM.rAnkle), wr = g(W), lh = g(LM.lHip), rh = g(LM.rHip);
  const footSeparationShoulders = vis(la, ra) && scale.shoulderWidth ? r2(Math.abs(la!.x - ra!.x) / scale.shoulderWidth) : null;
  const wristBodyArm = vis(wr, lh, rh) && scale.armLength ? r2(Math.hypot(wr!.x - midP(lh!, rh!).x, wr!.y - midP(lh!, rh!).y) / scale.armLength) : null;
  // Recorrido de la muñeca desde el armado al impacto, en longitudes de brazo
  let path = 0;
  let pathOk = false;
  if (phases.backswing !== null && scale.armLength) {
    let prev: Px | null = null;
    for (const f of frames) {
      if (f.t < phases.backswing || f.t > phases.impact) continue;
      const p = px(f.lm, W, w, h);
      if (p && p.v >= 0.5) {
        if (prev) path += Math.hypot(p.x - prev.x, p.y - prev.y);
        prev = p;
        pathOk = true;
      }
    }
  }
  const backswingPathArm = pathOk && scale.armLength ? r2(path / scale.armLength) : null;
  // Oscilación de la pelvis tras el impacto (desviación típica), en longitudes de pierna
  const after = frames.filter((f) => f.t > phases.impact && f.t <= phases.impact + 0.6);
  const hipY = after.map((f) => {
    const a = px(f.lm, LM.lHip, w, h), b = px(f.lm, LM.rHip, w, h);
    return vis(a, b) ? midP(a!, b!).y : null;
  }).filter((x): x is number => x !== null);
  const mean = hipY.reduce((s, x) => s + x, 0) / (hipY.length || 1);
  const sd = hipY.length > 3 ? Math.sqrt(hipY.reduce((s, x) => s + (x - mean) ** 2, 0) / hipY.length) : null;
  const pelvisOscillationLeg = sd !== null && scale.legLength ? r2(sd / scale.legLength) : null;
  const kneeImpact = fi ? kneeFlexion(fi.frame, w, h) : null;
  const kneeExtensionDeg = knee !== null && kneeImpact !== null ? r1(knee - kneeImpact) : null;

  // Coordinación: picos de velocidad por segmento en la ventana aceleración → impacto
  const norm = scale.armLength ?? Math.max(w, h) * 0.3;
  const seg: Record<SequenceSegment, (lm: Landmark[]) => Px | null> = {
    legs: (lm) => {
      const a = px(lm, LM.lKnee, w, h), b = px(lm, LM.rKnee, w, h);
      return vis(a, b) ? midP(a!, b!) : null;
    },
    pelvis: (lm) => {
      const a = px(lm, LM.lHip, w, h), b = px(lm, LM.rHip, w, h);
      return vis(a, b) ? midP(a!, b!) : null;
    },
    trunk: (lm) => {
      const a = px(lm, LM.lShoulder, w, h), b = px(lm, LM.rShoulder, w, h);
      return vis(a, b) ? midP(a!, b!) : null;
    },
    shoulder: (lm) => px(lm, S, w, h),
    elbow: (lm) => px(lm, E, w, h),
    racket: (lm) => px(lm, W, w, h), // muñeca como aproximación de la pala
  };
  const peaks: Coordination["peaks"] = {};
  const peakSpeed: Partial<Record<SequenceSegment, number>> = {};
  const start = phases.acceleration !== null ? Math.max(phases.acceleration - 0.15, frames[0]!.t) : phases.impact - 0.4;
  const span = phases.impact - start;
  for (const k of Object.keys(seg) as SequenceSegment[]) {
    const sp = speedSeries(frames, seg[k], norm);
    let bi = -1;
    let bv = -1;
    frames.forEach((f, i) => {
      if (f.t < start || f.t > phases.impact + 0.05) return;
      const v = sp[i];
      if (v !== null && v !== undefined && v > bv) {
        bv = v;
        bi = i;
      }
    });
    if (bi >= 0 && span > 0) {
      peaks[k] = Math.round(((frames[bi]!.t - start) / span) * 100);
      peakSpeed[k] = bv;
    }
  }
  const order: SequenceSegment[] = ["pelvis", "trunk", "elbow", "racket"];
  let ok = 0;
  let n = 0;
  for (let i = 0; i < order.length - 1; i++) {
    const a = peaks[order[i]!], b = peaks[order[i + 1]!];
    if (a === undefined || b === undefined) continue;
    n++;
    if (a <= b + 5) ok++; // se solapan: 5 % de margen
  }
  const orderScore = n ? Math.round((ok / n) * 100) : null;
  const trunkToWrist = peakSpeed.trunk !== undefined && peakSpeed.racket ? r2(peakSpeed.trunk / peakSpeed.racket) : null;

  // Visibilidad de las articulaciones clave alrededor del golpe
  const near = frames.filter((f) => Math.abs(f.t - contact.t) <= 0.6);
  const keys = [S, E, W, LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle];
  const visShare = near.length ? near.filter((f) => f.lm && keys.every((k) => (f.lm![k]?.v ?? 0) >= 0.5)).length / near.length : 0;
  const dts = frames.slice(1).map((f, i) => f.t - frames[i]!.t).filter((x) => x > 0);
  const fps = dts.length ? Math.round(1 / (median(dts) ?? 1)) : 0;

  return {
    engine: BIOMECH_ENGINE_VERSION,
    arm,
    fps,
    scale,
    phases,
    values,
    normalized: { footSeparationShoulders, wristBodyArm, backswingPathArm, pelvisOscillationLeg, kneeExtensionDeg },
    coordination: { peaks, orderScore, trunkToWrist },
    visibility: r2(visShare),
  };
}

// Motor biomecánico -------------------------------------------------------------------------------

export type Zone = "preferred" | "tolerance" | "review" | "not_evaluable";

/**
 * Zona de un valor teniendo en cuenta su incertidumbre (margen): si el valor ± margen toca el rango
 * preferente, NO hay evidencia suficiente de desviación (p. ej. 65° ± 10° con preferente hasta 60°).
 * Fuera de tolerancia → «revisión» (comprobar contexto), que NO equivale a error.
 */
export function classifyZone(value: number | null, spec: VariableSpec, margin = 0): Zone {
  if (value === null || !Number.isFinite(value)) return "not_evaluable";
  const [p0, p1] = spec.preferred;
  if (value >= p0 - margin && value <= p1 + margin) return "preferred";
  if (spec.tolerance) {
    const [t0, t1] = spec.tolerance;
    if (value >= t0 - margin && value <= t1 + margin) return "tolerance";
  }
  return "review";
}

export type VariableResult = MeasuredValue & {
  preferred: [number, number] | null;
  tolerance: [number, number] | null;
  margin: number;
  zone: Zone;
  essential: boolean;
  /** Cómo se ve esta variable desde la perspectiva elegida. */
  observability: Observability;
};
export type RuleResult = { code: string; label: string; status: "confirmed" | "review"; evidence: { signal: RuleSignal; text: string; t: number | null }[]; correction: string };
export type BiomechResult = {
  engine: string;
  configVersion: string;
  configStatus: BiomechConfig["status"];
  stroke: string;
  family: BiomechFamily | null;
  variables: VariableResult[];
  components: Partial<Record<keyof ScoreWeights, { value: number; source: "measured" | "interpretation" }>>;
  /** Compatibilidad biomecánica 0–100 (null si faltan variables esenciales o datos). */
  score: number | null;
  /** Confianza del análisis 0–1, SEPARADA de la puntuación. */
  confidence: number;
  confidenceFactors: Record<string, number>;
  classification: "compatible" | "functional_variant" | "requires_review" | "not_evaluable";
  missingEssential: string[];
  rules: RuleResult[];
  signals: Partial<Record<RuleSignal, { on: boolean; text: string; t: number | null }>>;
};

/** Interpretación (de la revisión del vídeo) para lo que el esqueleto no mide: 0–10 por criterio. */
export type Interpretation = Partial<Record<"impact" | "prep" | "finish" | "chain", number | null>>;

/** Señales para las reglas multivariable (cada una con su texto y su instante). */
export function computeSignals(m: Measurement, vars: VariableResult[], cfg: BiomechConfig): BiomechResult["signals"] {
  const th = { ...DEFAULT_THRESHOLDS, ...cfg.thresholds };
  const v = (c: BiomechVar) => vars.find((x) => x.code === c);
  const out: BiomechResult["signals"] = {};
  const knee = v("knee_flex_load");
  if (knee && knee.zone === "review" && knee.value !== null && knee.preferred && knee.value < knee.preferred[0]) {
    out.knee_low = { on: true, text: `flexión de rodilla en la carga ${knee.value}° (preferente provisional ${knee.preferred[0]}–${knee.preferred[1]}° ± ${knee.margin}°)`, t: knee.t };
  }
  // Extensión de piernas: de la carga al impacto las rodillas deberían estirarse algo
  if (m.normalized.kneeExtensionDeg !== null && m.normalized.kneeExtensionDeg < th.legExtensionDeg) {
    out.no_leg_extension = { on: true, text: `las rodillas apenas se estiran de la carga al impacto (${m.normalized.kneeExtensionDeg}°; umbral provisional ${th.legExtensionDeg}°)`, t: m.phases.impact };
  }
  if (m.coordination.trunkToWrist !== null && m.coordination.trunkToWrist < th.armDependenceRatio) {
    out.arm_dependence = { on: true, text: `el tronco apenas se mueve respecto a la muñeca (${m.coordination.trunkToWrist}; umbral provisional ${th.armDependenceRatio})`, t: m.phases.acceleration };
  }
  if (m.normalized.backswingPathArm !== null && m.normalized.backswingPathArm < th.shortBackswingArm) {
    out.short_backswing = { on: true, text: `recorrido de la muñeca del armado al impacto: ${m.normalized.backswingPathArm} longitudes de brazo (umbral provisional ${th.shortBackswingArm})`, t: m.phases.backswing };
  }
  if (m.normalized.pelvisOscillationLeg !== null && m.normalized.pelvisOscillationLeg > th.instabilityLeg) {
    out.instability = { on: true, text: `oscilación de la pelvis tras el impacto: ${m.normalized.pelvisOscillationLeg} longitudes de pierna (umbral provisional ${th.instabilityLeg})`, t: m.phases.impact };
  }
  if (m.coordination.orderScore !== null && m.coordination.orderScore < th.poorCoordination) {
    out.poor_coordination = { on: true, text: `orden de los picos pelvis → tronco → codo → muñeca: ${m.coordination.orderScore} % de pares en orden`, t: m.phases.acceleration };
  }
  if (m.phases.finish !== null && m.phases.finish - m.phases.impact < th.abruptFinishS) {
    out.abrupt_finish = { on: true, text: `la muñeca frena en ${Math.round((m.phases.finish - m.phases.impact) * 1000)} ms tras el impacto (sin desaceleración progresiva)`, t: m.phases.finish };
  }
  const path = v("racket_path_deg");
  if (path && path.zone === "review" && path.value !== null && path.preferred && path.value < path.preferred[0]) {
    out.racket_path_flat = { on: true, text: `dirección de la muñeca ${path.value}° (preferente provisional ${path.preferred[0]}–${path.preferred[1]}°)`, t: path.t };
  }
  if (m.normalized.wristBodyArm !== null && m.normalized.wristBodyArm < 0.35) {
    out.late_impact = { on: true, text: `muñeca muy cerca del cuerpo en el impacto (${m.normalized.wristBodyArm} longitudes de brazo)`, t: m.phases.impact };
  }
  return out;
}

/**
 * Motor biomecánico: rangos con incertidumbre + coordinación + reglas multivariable + puntuación por
 * familia + confianza separada. Una desviación aislada NUNCA es por sí sola un error.
 */
export function evaluateBiomech(
  m: Measurement,
  stroke: string,
  cfg: BiomechConfig,
  extra: {
    interpretation?: Interpretation;
    perspective?: "optimal" | "acceptable" | "poor" | "unknown";
    /** Perspectiva elegida y óptima (grados): cambian las variables evaluables y la confianza. */
    perspectiveDeg?: Perspective | null;
    optimalDeg?: Perspective | null;
    identification?: number;
  } = {},
): BiomechResult {
  // Solo las referencias de ESTE golpe (nunca se mezclan con las de otro)
  const spec = cfg.strokes[stroke] ?? null;
  const deg = extra.perspectiveDeg ?? null;
  const variables: VariableResult[] = m.values.map((mv) => {
    const vs = spec?.variables.find((x) => x.code === mv.code) ?? null;
    const obs: Observability = deg !== null && OBSERVABILITY[mv.code as BiomechVar] ? OBSERVABILITY[mv.code as BiomechVar][deg] : "good";
    // Con limitaciones de perspectiva, el margen de incertidumbre crece; si no se ve, no se evalúa
    const margin = (cfg.margins[mv.code as BiomechVar] ?? 10) * (obs === "limited" ? 1.5 : 1);
    const hidden = obs === "none";
    return {
      ...mv,
      ...(hidden ? { kind: "not_evaluable" as const, value: null, note: `no observable desde ${deg}° (perspectiva elegida)` } : obs === "limited" ? { note: `${mv.note} · perspectiva con limitaciones` } : {}),
      preferred: vs?.preferred ?? null,
      tolerance: vs?.tolerance ?? null,
      margin,
      zone: vs && !hidden ? classifyZone(mv.kind === "not_evaluable" ? null : mv.value, vs, margin) : "not_evaluable",
      essential: Boolean(vs?.essential),
      observability: obs,
    };
  });
  const relevant = variables.filter((x) => x.preferred);
  const missingEssential = relevant.filter((x) => x.essential && x.zone === "not_evaluable").map((x) => x.code);
  const signals = computeSignals(m, variables, cfg);

  // Reglas multivariable: confirmadas con ≥ minEvidence señales; con 1, «revisión»
  const rules: RuleResult[] = [];
  for (const r of cfg.rules) {
    if (r.families && spec && !r.families.includes(spec.family)) continue;
    const ev = r.signals.filter((s) => signals[s]?.on).map((s) => ({ signal: s, text: signals[s]!.text, t: signals[s]!.t }));
    if (!ev.length) continue;
    rules.push({ code: r.code, label: r.label, status: ev.length >= r.minEvidence ? "confirmed" : "review", evidence: ev, correction: r.correction });
  }

  // Componentes (0–100)
  const zoneScore: Record<Zone, number | null> = { preferred: 100, tolerance: 80, review: 55, not_evaluable: null };
  const zs = relevant.map((x) => zoneScore[x.zone]).filter((x): x is number => x !== null);
  const components: BiomechResult["components"] = {};
  if (zs.length) components.ranges = { value: Math.round(zs.reduce((s, x) => s + x, 0) / zs.length), source: "measured" };
  const measuredChain = spec && ["explosive", "rotational", "ascending"].includes(spec.family) ? m.coordination.orderScore : null;
  if (measuredChain !== null) components.chain = { value: measuredChain, source: "measured" };
  else if (extra.interpretation?.chain != null) components.chain = { value: Math.round(extra.interpretation.chain * 10), source: "interpretation" };
  for (const k of ["impact", "prep", "finish"] as const) {
    const v = extra.interpretation?.[k];
    if (v != null) components[k] = { value: Math.round(v * 10), source: "interpretation" };
  }

  // Puntuación por familia (pesos del grupo); sin esenciales o con menos de 3 componentes → sin nota
  const weights = spec ? cfg.weights[spec.weightsGroup] : undefined;
  const score = spec && weights && !missingEssential.length ? familyScore(components, weights) : null;

  // Confianza separada: visibilidad, perspectiva, frecuencia de grabación, identificación y datos
  const persp =
    deg !== null && extra.optimalDeg != null
      ? Math.min(perspectiveFactor(deg, extra.optimalDeg), extra.perspective === "poor" ? 0.45 : 1)
      : { optimal: 1, acceptable: 0.75, poor: 0.45, unknown: 0.6 }[extra.perspective ?? "unknown"];
  const fpsF = m.fps >= 120 ? 1 : m.fps >= 60 ? 0.9 : m.fps >= 30 ? (spec?.family === "explosive" ? 0.6 : 0.75) : 0.4;
  const evalShare = relevant.length ? relevant.filter((x) => x.zone !== "not_evaluable").length / relevant.length : 0;
  const factors = { visibility: m.visibility, perspective: persp, frameRate: fpsF, identification: extra.identification ?? 0.7, data: r2(evalShare) };
  const confidence = r2(Math.min(...Object.values(factors)) * 0.5 + (Object.values(factors).reduce((s, x) => s + x, 0) / Object.values(factors).length) * 0.5);

  const confirmed = rules.some((r) => r.status === "confirmed");
  const deviations = relevant.some((x) => x.zone === "review" || x.zone === "tolerance");
  const coordinated = (components.chain?.value ?? 0) >= 70 && !signals.instability?.on;
  const classification: BiomechResult["classification"] =
    !spec || missingEssential.length || score === null
      ? "not_evaluable"
      : confirmed
        ? "requires_review"
        : deviations && coordinated
          ? "functional_variant"
          : deviations
            ? "requires_review"
            : "compatible";

  return {
    engine: BIOMECH_ENGINE_VERSION,
    configVersion: cfg.version,
    configStatus: cfg.status,
    stroke,
    family: spec?.family ?? null,
    variables,
    components,
    score,
    confidence,
    confidenceFactors: factors,
    classification,
    missingEssential,
    rules,
    signals,
  };
}

/**
 * Puntuación = suma de cada componente (0–100) por su peso, renormalizando si falta alguno.
 * Necesita al menos 3 componentes; si no, no hay nota (no se inventa).
 * Ej.: cadena 90, impacto 85, rangos 65, preparación 85, final 90 con 35/25/20/10/10 → 83,25.
 */
export function familyScore(components: BiomechResult["components"], weights: ScoreWeights): number | null {
  let sum = 0;
  let w = 0;
  let count = 0;
  for (const k of Object.keys(weights) as (keyof ScoreWeights)[]) {
    const c = components[k];
    if (!c) continue;
    sum += c.value * weights[k];
    w += weights[k];
    count++;
  }
  return count >= 3 && w > 0 ? Math.round((sum / w) * 100) / 100 : null;
}

/** Comprueba que una configuración es coherente antes de activarla (para el panel). */
export function validateBiomechConfig(cfg: BiomechConfig): string[] {
  const errs: string[] = [];
  if (!cfg.version) errs.push("falta la versión");
  for (const [stroke, s] of Object.entries(cfg.strokes)) {
    if (!cfg.weights[s.weightsGroup]) errs.push(`${stroke}: grupo de pesos «${s.weightsGroup}» no existe`);
    for (const v of s.variables) {
      if (!BIOMECH_VARS.includes(v.code)) errs.push(`${stroke}: variable desconocida ${v.code}`);
      if (v.preferred[0] > v.preferred[1]) errs.push(`${stroke}.${v.code}: rango preferente al revés`);
      if (v.tolerance && (v.tolerance[0] > v.preferred[0] || v.tolerance[1] < v.preferred[1])) errs.push(`${stroke}.${v.code}: la tolerancia no contiene el rango preferente`);
    }
  }
  for (const [g, w] of Object.entries(cfg.weights)) {
    const sum = w.chain + w.impact + w.ranges + w.prep + w.finish;
    if (Math.abs(sum - 100) > 0.5) errs.push(`pesos «${g}» suman ${sum}, no 100`);
  }
  return errs;
}

/**
 * Evolución temporal de las variables principales (para el modo de validación): flexión de rodilla,
 * flexión del codo que golpea y velocidad de la muñeca (longitudes de brazo por segundo), filtradas.
 */
export function angleSeries(raw: PoseFrame[], w: number, h: number, arm: "left" | "right"): { t: number; knee: number | null; elbow: number | null; wristSpeed: number | null }[] {
  const frames = oneEuroFilter(raw);
  const scale = bodyScale(frames, w, h);
  const S = arm === "left" ? LM.lShoulder : LM.rShoulder;
  const E = arm === "left" ? LM.lElbow : LM.rElbow;
  const Wr = arm === "left" ? LM.lWrist : LM.rWrist;
  const sp = speedSeries(frames, (lm) => px(lm, Wr, w, h), scale.armLength ?? Math.max(w, h) * 0.3);
  return frames.map((f, i) => {
    const s = px(f.lm, S, w, h), e = px(f.lm, E, w, h), wr = px(f.lm, Wr, w, h);
    return {
      t: f.t,
      knee: kneeFlexion(f, w, h) === null ? null : r1(kneeFlexion(f, w, h)!),
      elbow: vis(s, e, wr) ? r1(180 - angleAt(s!, e!, wr!)) : null,
      wristSpeed: sp[i] === null || sp[i] === undefined ? null : r2(sp[i]!),
    };
  });
}

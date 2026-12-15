/**
 * PuntoLab Vision · golpes.
 *
 * - Localiza el momento del impacto (pico de velocidad de la muñeca que golpea).
 * - Sugiere qué golpe es con reglas sencillas y explicables sobre el esqueleto.
 *   Es una ESTIMACIÓN (sin pelota ni pala no se puede saber con certeza): se
 *   devuelve con su confianza, que nunca pasa de 0,6, y el jugador la confirma.
 * - Mide la posición del cuerpo en el impacto y la compara con la guía del golpe.
 */
import { angleAt, dist, leanFromVertical, mean, mid, applyHomography, homography, type Point } from "./geometry";
import { HALF_COURT, LM, type Calibration, type CameraView, type Landmark, type Metric, type PoseFrame } from "./metrics";

/** Familias de golpes de la metodología PuntoLab. */
export const STROKE_CATEGORIES = ["attack", "defense", "transition"] as const;
export type StrokeCategory = (typeof STROKE_CATEGORIES)[number];

/** Golpes de la metodología base («Guía de objetivos tácticos»), agrupados por familia. */
export const STROKES_BY_CATEGORY: Record<StrokeCategory, readonly string[]> = {
  attack: [
    "volea_cortada_derecha", "volea_cortada_reves", "volea_plana_derecha", "volea_plana_reves",
    "volea_bloqueo_derecha", "volea_bloqueo_reves", "volea_reja_derecha", "volea_reja_reves", "dejada", "vibora",
    "remate_liftado", "remate_plano", "remate_por_tres", "remate_por_cuatro",
  ],
  defense: [
    "derecha_plana", "reves_plano", "derecha_liftada", "reves_liftado",
    "salida_pared_derecha", "salida_pared_reves",
    "doble_pared_abierta_derecha", "doble_pared_abierta_reves", "doble_pared_cerrada_derecha", "doble_pared_cerrada_reves",
    "globo_alto_derecha", "globo_alto_reves", "globo_rapido_derecha", "globo_rapido_reves",
  ],
  transition: [
    "saque", "chiquita_derecha", "chiquita_reves",
    "volea_transicion_derecha", "volea_transicion_reves", "bandeja", "gancho", "rulo",
  ],
};

/**
 * Familias de golpes de la guía (las que se muestran en el inicio), con sus golpes.
 * Entre todas suman exactamente los golpes activos.
 */
export const STROKE_FAMILIES: readonly { key: string; strokes: readonly string[] }[] = [
  { key: "serve", strokes: ["saque"] },
  {
    key: "baseline",
    strokes: [
      "derecha_plana", "reves_plano", "derecha_liftada", "reves_liftado",
      "salida_pared_derecha", "salida_pared_reves",
      "doble_pared_abierta_derecha", "doble_pared_abierta_reves", "doble_pared_cerrada_derecha", "doble_pared_cerrada_reves",
    ],
  },
  { key: "lobs", strokes: ["globo_alto_derecha", "globo_alto_reves", "globo_rapido_derecha", "globo_rapido_reves", "chiquita_derecha", "chiquita_reves"] },
  {
    key: "volleys",
    strokes: [
      "volea_cortada_derecha", "volea_cortada_reves", "volea_plana_derecha", "volea_plana_reves",
      "volea_bloqueo_derecha", "volea_bloqueo_reves", "volea_reja_derecha", "volea_reja_reves",
      "volea_transicion_derecha", "volea_transicion_reves",
    ],
  },
  { key: "dropShot", strokes: ["dejada"] },
  { key: "overheads", strokes: ["bandeja", "vibora", "gancho", "rulo"] },
  { key: "smashes", strokes: ["remate_liftado", "remate_plano", "remate_por_tres", "remate_por_cuatro"] },
];

/** Golpes activos, en el orden de la metodología. */
export const STROKE_CODES: readonly string[] = [...STROKES_BY_CATEGORY.attack, ...STROKES_BY_CATEGORY.defense, ...STROKES_BY_CATEGORY.transition];
/** Golpes de la primera versión (siguen existiendo en análisis antiguos). */
export const LEGACY_STROKES = [
  "derecha", "reves", "globo", "salida_pared", "bajada_pared", "resto",
  "volea_derecha", "volea_reves", "remate", "globo_derecha", "globo_reves",
  // Fuera de la guía de objetivos tácticos (dic 2026)
  "pared_lateral_derecha", "pared_lateral_reves", "bajada_pared_derecha", "bajada_pared_reves",
  "chiquita_pared_derecha", "chiquita_pared_reves",
] as const;
export type Stroke = string;

export function strokeCategory(stroke: string): StrokeCategory | null {
  for (const c of STROKE_CATEGORIES) if (STROKES_BY_CATEGORY[c].includes(stroke)) return c;
  return null;
}

/**
 * Lo que el esqueleto solo no puede distinguir (depende de la pelota, de la pared o del efecto):
 * golpes de pared, chiquitas, plano/liftado, rulo, gancho y voleas de transición.
 * La detección propone la variante básica y el jugador corrige.
 */
export const NOT_DETECTABLE: string[] = [
  ...STROKES_BY_CATEGORY.attack.filter((s) => !["vibora", "remate_plano"].includes(s)),
  ...STROKES_BY_CATEGORY.defense.filter((s) => /pared|liftad|rapido/.test(s)),
  ...STROKES_BY_CATEGORY.transition.filter((s) => s !== "saque" && s !== "bandeja"),
];

export type Contact = { index: number; t: number; arm: "left" | "right"; peakSpeed: number };

export type StrokeDetection = {
  stroke: Stroke | null;
  candidates: Stroke[];
  confidence: number;
  contact: Contact | null;
  reason: "ok" | "no_swing" | "side_unknown" | "few_frames";
};

export type GuideStep = { title: string; detail: string; joints?: string };
export type GuidePosition = {
  phase: string;
  cue: string;
  metric?: string;
  min?: number;
  max?: number;
  topic?: string;
  /** Explicación del entrenador de cómo corregirlo (tiene prioridad sobre la memoria base). */
  improve?: string;
};
/** Paso para ejecutar el golpe y la mecánica: qué articulaciones y músculos se activan en ese paso. */
export type StrokeGuide = {
  stroke: Stroke;
  name: string;
  category: StrokeCategory | "other";
  active: boolean;
  required_view: CameraView;
  optional_views: CameraView[];
  steps: GuideStep[];
  positions: GuidePosition[];
  status: "draft" | "validated";
  /** Objetivo del golpe: para qué sirve y qué tiene que conseguir. */
  objective?: string | null;
};

const MIN_VIS = 0.5;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
type Full = { t: number; lm: Landmark[] };

function px(f: Full, i: number, W: number, H: number): Point {
  const l = f.lm[i]!;
  return { x: l.x * W, y: l.y * H };
}
const vis = (f: Full, ...idx: number[]) => Math.min(...idx.map((i) => f.lm[i]?.v ?? 0));
const BODY = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip];

/** Momento del impacto: pico de velocidad de la muñeca más rápida (en largos de tronco por segundo). */
export function findContact(frames: PoseFrame[], width: number, height: number): Contact | null {
  const usable = frames
    .map((f, index) => ({ f: f as Full, index }))
    .filter(({ f }) => f.lm && vis(f, ...BODY) >= MIN_VIS);
  if (usable.length < 2) return null;
  let best: Contact | null = null;
  for (const arm of ["left", "right"] as const) {
    const w = arm === "left" ? LM.lWrist : LM.rWrist;
    // Velocidad con la diferencia hacia atrás: el impacto es el fotograma al que la muñeca llega más rápido
    for (let k = 1; k < usable.length; k++) {
      const a = usable[k - 1]!;
      const c = usable[k]!;
      if (vis(a.f, w) < MIN_VIS || vis(c.f, w) < MIN_VIS) continue;
      const dt = c.f.t - a.f.t;
      if (dt <= 0 || dt > 0.3) continue;
      const torso = dist(mid(px(c.f, LM.lShoulder, width, height), px(c.f, LM.rShoulder, width, height)), mid(px(c.f, LM.lHip, width, height), px(c.f, LM.rHip, width, height)));
      if (!(torso > 0)) continue;
      const speed = dist(px(a.f, w, width, height), px(c.f, w, width, height)) / dt / torso;
      if (!best || speed > best.peakSpeed) best = { index: c.index, t: c.f.t, arm, peakSpeed: round(speed, 2) };
    }
  }
  return best;
}

type Features = {
  height: number; // muñeca sobre la línea de hombros, en largos de tronco (0 = hombros, −1 ≈ cadera)
  aboveHead: boolean;
  elbow: number; // ángulo hombro-codo-muñeca
  side: number | null; // >0 lado del brazo que golpea (derecha/drive), <0 cruzado (revés); null si no se ve
  lateral: number | null; // separación de la muñeca respecto a su hombro, en largos de tronco (vista frontal)
  amplitude: number; // recorrido de la muñeca ±0,6 s, en largos de tronco
  followHigh: boolean; // tras el impacto la muñeca acaba por encima de la cabeza
  staticBefore: boolean; // pies casi quietos el segundo anterior
  depth: number | null; // metros desde el fondo (si la pista está calibrada)
  visibility: number;
};

function features(frames: PoseFrame[], c: Contact, W: number, H: number, calibration?: Calibration | null): Features | null {
  const f = frames[c.index] as Full;
  if (!f?.lm) return null;
  const w = c.arm === "left" ? LM.lWrist : LM.rWrist;
  const e = c.arm === "left" ? LM.lElbow : LM.rElbow;
  const s = c.arm === "left" ? LM.lShoulder : LM.rShoulder;
  const so = c.arm === "left" ? LM.rShoulder : LM.lShoulder;
  const P = (i: number, g: Full = f) => px(g, i, W, H);
  const S = mid(P(LM.lShoulder), P(LM.rShoulder));
  const Hm = mid(P(LM.lHip), P(LM.rHip));
  const torso = dist(S, Hm);
  const shoulderW = dist(P(s), P(so));
  const Wp = P(w);
  const frontalish = shoulderW / torso > 0.35;
  const armSign = Math.sign(P(s).x - P(so).x);
  const near = frames
    .map((g, i) => ({ g: g as Full, i }))
    .filter(({ g }) => g.lm && Math.abs(g.t - c.t) <= 0.6 && vis(g, w) >= MIN_VIS);
  let amp = 0;
  for (let k = 1; k < near.length; k++) amp += dist(P(w, near[k - 1]!.g), P(w, near[k]!.g));
  const after = frames.filter((g) => g.lm && g.t > c.t && g.t <= c.t + 0.8) as Full[];
  const before = frames.filter((g) => g.lm && g.t >= c.t - 1 && g.t < c.t) as Full[];
  const feet = before.map((g) => mid(P(LM.lAnkle, g), P(LM.rAnkle, g)));
  const moved = feet.length > 1 ? Math.max(...feet.map((p) => dist(p, feet[0]!))) / torso : 0;
  let depth: number | null = null;
  if (calibration) {
    const h = homography(calibration.corners.map((q) => ({ x: q.x * W, y: q.y * H })), [
      { x: 0, y: 0 },
      { x: HALF_COURT.width, y: 0 },
      { x: HALF_COURT.width, y: HALF_COURT.depth },
      { x: 0, y: HALF_COURT.depth },
    ]);
    if (h) depth = applyHomography(h, mid(P(LM.lAnkle), P(LM.rAnkle))).y;
  }
  return {
    height: (S.y - Wp.y) / torso,
    aboveHead: Wp.y < P(LM.nose).y,
    elbow: angleAt(P(s), P(e), Wp),
    side: frontalish ? (((Wp.x - Hm.x) * armSign) / shoulderW) : null,
    lateral: frontalish ? Math.abs(Wp.x - P(s).x) / torso : null,
    amplitude: amp / torso,
    followHigh: after.some((g) => vis(g, w) >= MIN_VIS && P(w, g).y < P(LM.nose, g).y),
    staticBefore: before.length >= 3 && moved < 0.3,
    depth,
    visibility: mean([vis(f, w), vis(f, e), vis(f, s)]),
  };
}

/**
 * Sugiere el golpe. Reglas (orientativas, sin validar):
 * 1. Impacto por encima de la cabeza → remate (brazo estirado y muy alto), víbora (impacto lateral) o bandeja.
 * 2. Impacto por debajo de la cadera → saque (pies quietos antes) o globo (termina por encima de la cabeza).
 * 3. Resto → volea (cerca de la red, o recorrido corto de la muñeca) o golpe de fondo; derecha o revés según
 *    el lado del cuerpo donde impacta (solo se ve con toma de espaldas o de frente).
 */
export function detectStroke(
  frames: PoseFrame[],
  opts: { width: number; height: number; calibration?: Calibration | null },
): StrokeDetection {
  const contact = findContact(frames, opts.width, opts.height);
  if (!contact) return { stroke: null, candidates: [], confidence: 0, contact: null, reason: "few_frames" };
  if (contact.peakSpeed < 2) return { stroke: null, candidates: [], confidence: 0, contact, reason: "no_swing" };
  const x = features(frames, contact, opts.width, opts.height, opts.calibration);
  if (!x) return { stroke: null, candidates: [], confidence: 0, contact, reason: "few_frames" };
  const conf = (base: number) => round(Math.min(0.6, base * x.visibility), 2);

  if (x.aboveHead) {
    const candidates: Stroke[] = ["bandeja", "vibora", "remate_plano", "remate_liftado", "remate_por_tres", "remate_por_cuatro", "rulo", "gancho"];
    if (x.elbow >= 150 && x.height >= 0.9) return { stroke: "remate_plano", candidates, confidence: conf(0.55), contact, reason: "ok" };
    if (x.lateral !== null && x.lateral > 0.45) return { stroke: "vibora", candidates, confidence: conf(0.45), contact, reason: "ok" };
    return { stroke: "bandeja", candidates, confidence: conf(0.45), contact, reason: "ok" };
  }
  const sideKnown = x.side !== null && Math.abs(x.side) >= 0.15;
  const pick = (pair: [Stroke, Stroke], extra: Stroke[], base: number): StrokeDetection =>
    sideKnown
      ? { stroke: x.side! > 0 ? pair[0] : pair[1], candidates: [...pair, ...extra], confidence: conf(base), contact, reason: "ok" }
      : { stroke: null, candidates: [...pair, ...extra], confidence: 0, contact, reason: "side_unknown" };
  if (x.height < -0.8) {
    if (x.staticBefore) return { stroke: "saque", candidates: ["saque", "globo_alto_derecha", "globo_alto_reves", "chiquita_derecha", "chiquita_reves"], confidence: conf(0.4), contact, reason: "ok" };
    if (x.followHigh) return pick(["globo_alto_derecha", "globo_alto_reves"], ["globo_rapido_derecha", "globo_rapido_reves", "derecha_liftada", "reves_liftado"], 0.45);
  }
  const volley = x.depth !== null ? x.depth > 6.5 : x.amplitude < 1.6;
  const base = x.depth !== null ? 0.55 : 0.4;
  return volley
    ? pick(["volea_cortada_derecha", "volea_cortada_reves"], ["volea_plana_derecha", "volea_plana_reves", "volea_bloqueo_derecha", "volea_bloqueo_reves", "volea_transicion_derecha", "volea_transicion_reves"], base)
    : pick(["derecha_plana", "reves_plano"], ["derecha_liftada", "reves_liftado", "chiquita_derecha", "chiquita_reves"], base);
}

const ne = (code: string, unit: string, note: string): Metric => ({ code, value: null, unit, kind: "not_evaluable", confidence: 0, frames: 0, note });

/** Posición del cuerpo en el impacto (códigos contact_*). */
export function contactMetrics(frames: PoseFrame[], contact: Contact | null, opts: { width: number; height: number; view: CameraView }): Metric[] {
  const f = contact ? (frames[contact.index] as Full) : null;
  if (!contact || !f?.lm) {
    const note = "No se ha encontrado el momento del impacto";
    return [ne("contact_elbow_angle", "°", note), ne("contact_knee_flexion", "°", note), ne("contact_height", "×", note), ne("contact_trunk_lean", "°", note), ne("contact_lateral", "×", note)];
  }
  const { width: W, height: H, view } = opts;
  const P = (i: number) => px(f, i, W, H);
  const side = view === "side";
  const frontal = view === "back" || view === "front";
  const w = contact.arm === "left" ? LM.lWrist : LM.rWrist;
  const e = contact.arm === "left" ? LM.lElbow : LM.rElbow;
  const s = contact.arm === "left" ? LM.lShoulder : LM.rShoulder;
  const S = mid(P(LM.lShoulder), P(LM.rShoulder));
  const Hm = mid(P(LM.lHip), P(LM.rHip));
  const torso = dist(S, Hm);
  const v = round(mean([vis(f, w), vis(f, e), vis(f, s), vis(f, LM.lKnee, LM.rKnee)]), 3);
  const knee = Math.max(180 - angleAt(P(LM.lHip), P(LM.lKnee), P(LM.lAnkle)), 180 - angleAt(P(LM.rHip), P(LM.rKnee), P(LM.rAnkle)));
  const out: Metric[] = [
    { code: "contact_elbow_angle", value: round(angleAt(P(s), P(e), P(w)), 1), unit: "°", kind: side ? "measured" : "estimated", confidence: round(side ? v : v * 0.6, 3), frames: 1, note: side ? undefined : "Visto en escorzo: valor estimado" },
    { code: "contact_knee_flexion", value: round(knee, 1), unit: "°", kind: side ? "measured" : "estimated", confidence: round(side ? v : v * 0.6, 3), frames: 1, note: side ? undefined : "Visto en escorzo: valor estimado" },
    { code: "contact_height", value: round((S.y - P(w).y) / torso, 2), unit: "×", kind: "estimated", confidence: round(v * 0.8, 3), frames: 1, note: "Altura de la muñeca sobre los hombros, en largos de tronco (0 = hombros, −1 ≈ cadera)" },
    { code: "contact_trunk_lean", value: round(leanFromVertical(Hm, S), 1), unit: "°", kind: "measured", confidence: v, frames: 1, note: frontal ? "Inclinación lateral" : "Inclinación hacia delante" },
    frontal
      ? { code: "contact_lateral", value: round(Math.abs(P(w).x - Hm.x) / torso, 2), unit: "×", kind: "estimated", confidence: round(v * 0.7, 3), frames: 1, note: "Separación de la muñeca respecto al centro del cuerpo, en largos de tronco" }
      : ne("contact_lateral", "×", "La separación lateral se mide grabando de espaldas o de frente"),
  ];
  return out.filter((m) => m.value === null || Number.isFinite(m.value));
}

export type PositionCheck = GuidePosition & { value: number | null; kind: Metric["kind"] | null; status: "ok" | "improve" | "not_evaluable" | "info" };

/** Compara la posición del jugador con la de la guía (cada punto con métrica y rango). */
export function checkPositions(positions: GuidePosition[], metrics: Pick<Metric, "code" | "value" | "kind">[]): PositionCheck[] {
  return positions.map((p) => {
    if (!p.metric) return { ...p, value: null, kind: null, status: "info" };
    const m = metrics.find((x) => x.code === p.metric);
    if (!m || m.value === null || m.kind === "not_evaluable") return { ...p, value: null, kind: m?.kind ?? null, status: "not_evaluable" };
    const value = Number(m.value);
    const ok = (p.min === undefined || value >= p.min) && (p.max === undefined || value <= p.max);
    return { ...p, value, kind: m.kind, status: ok ? "ok" : "improve" };
  });
}

/** Recupera el esqueleto guardado con compressPose (13 puntos) en formato de 33 puntos. */
export function decompressPose(stored: { t: number; p: number[] | null }[] | null | undefined): PoseFrame[] {
  const keep = Object.values(LM);
  return (stored ?? []).map((f) => {
    if (!f.p) return { t: f.t, lm: null };
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));
    keep.forEach((idx, k) => (lm[idx] = { x: f.p![k * 3]!, y: f.p![k * 3 + 1]!, v: f.p![k * 3 + 2]! }));
    return { t: f.t, lm };
  });
}

/** Fotograma más cercano a un instante (para dibujar la posición en el impacto). */
export function frameAt(frames: PoseFrame[], t: number): PoseFrame | null {
  let best: PoseFrame | null = null;
  for (const f of frames) if (f.lm && (!best || Math.abs(f.t - t) < Math.abs(best.t - t))) best = f;
  return best;
}

/**
 * Todos los golpes del vídeo: picos de velocidad de la muñeca que golpea (al menos la mitad del pico
 * máximo y 2 largos de tronco por segundo), separados al menos 0,8 s.
 */
export function findContacts(frames: PoseFrame[], width: number, height: number): Contact[] {
  const best = findContact(frames, width, height);
  if (!best || best.peakSpeed < 2) return best ? [best] : [];
  const w = best.arm === "left" ? LM.lWrist : LM.rWrist;
  const usable = frames
    .map((f, index) => ({ f: f as Full, index }))
    .filter(({ f }) => f.lm && vis(f, ...BODY) >= MIN_VIS && vis(f, w) >= MIN_VIS);
  const speeds: Contact[] = [];
  for (let k = 1; k < usable.length; k++) {
    const a = usable[k - 1]!;
    const c = usable[k]!;
    const dt = c.f.t - a.f.t;
    if (dt <= 0 || dt > 0.3) continue;
    const torso = dist(mid(px(c.f, LM.lShoulder, width, height), px(c.f, LM.rShoulder, width, height)), mid(px(c.f, LM.lHip, width, height), px(c.f, LM.rHip, width, height)));
    if (!(torso > 0)) continue;
    speeds.push({ index: c.index, t: c.f.t, arm: best.arm, peakSpeed: round(dist(px(a.f, w, width, height), px(c.f, w, width, height)) / dt / torso, 2) });
  }
  const threshold = Math.max(2, best.peakSpeed / 2);
  const out: Contact[] = [];
  for (const s of [...speeds].sort((a, b) => b.peakSpeed - a.peakSpeed)) {
    if (s.peakSpeed < threshold) break;
    if (out.every((o) => Math.abs(o.t - s.t) >= 0.8)) out.push(s);
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Posición en el impacto de TODOS los golpes del vídeo: la media de cada medida
 * (cada golpe cuenta igual). Si solo hay uno, es la de ese golpe.
 */
export function contactMetricsAll(frames: PoseFrame[], contacts: Contact[], opts: { width: number; height: number; view: CameraView }): Metric[] {
  if (contacts.length <= 1) return contactMetrics(frames, contacts[0] ?? null, opts);
  const per = contacts.map((c) => contactMetrics(frames, c, opts));
  return per[0]!.map((first) => {
    const all = per.map((ms) => ms.find((m) => m.code === first.code)).filter((m): m is Metric => Boolean(m && m.value !== null));
    if (!all.length) return first;
    return {
      ...first,
      value: round(mean(all.map((m) => m.value!)), 2),
      kind: all.some((m) => m.kind === "measured") ? "measured" : "estimated",
      confidence: round(mean(all.map((m) => m.confidence)), 3),
      frames: all.length,
      note: `Media de ${all.length} golpes${first.note ? `. ${first.note}` : ""}`,
    };
  });
}

/** Un segundo del vídeo: cuánto se ve al jugador, cuántos golpes hay y cuánto flexiona. */
export type SecondSummary = { s: number; visible: number; hits: number; knee: number | null };

/** Análisis segundo a segundo de todo el vídeo. */
export function timeline(frames: PoseFrame[], contacts: Contact[], width: number, height: number): SecondSummary[] {
  const last = frames.length ? Math.floor(frames[frames.length - 1]!.t) : -1;
  const out: SecondSummary[] = [];
  for (let s = 0; s <= last; s++) {
    const fs = frames.filter((f) => f.t >= s && f.t < s + 1);
    const seen = fs.filter((f) => f.lm && vis(f as Full, ...BODY) >= MIN_VIS) as Full[];
    const knees = seen
      .filter((f) => vis(f, LM.lHip, LM.lKnee, LM.lAnkle, LM.rHip, LM.rKnee, LM.rAnkle) >= MIN_VIS)
      .map((f) => {
        const P = (i: number) => px(f, i, width, height);
        return Math.max(180 - angleAt(P(LM.lHip), P(LM.lKnee), P(LM.lAnkle)), 180 - angleAt(P(LM.rHip), P(LM.rKnee), P(LM.rAnkle)));
      });
    out.push({
      s,
      visible: fs.length ? round(seen.length / fs.length, 2) : 0,
      hits: contacts.filter((c) => c.t >= s && c.t < s + 1).length,
      knee: knees.length ? round(mean(knees), 1) : null,
    });
  }
  return out;
}

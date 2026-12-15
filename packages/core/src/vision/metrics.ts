/**
 * PuntoLab Vision · de esqueleto a métricas.
 *
 * Entrada: fotogramas con los 33 puntos de MediaPipe Pose (coordenadas
 * normalizadas 0–1 y visibilidad), el tamaño del vídeo, el ángulo de cámara
 * y, opcionalmente, la calibración de la pista (4 esquinas de media pista).
 * Salida: métricas, cada una marcada como medida, estimada o no evaluable,
 * con su confianza y los fotogramas en que se basa. Nunca se inventa un valor.
 */
import { angleAt, applyHomography, dist, homography, leanFromVertical, mean, mid, percentile, type Point } from "./geometry";

export const ALGORITHM_VERSION = "vision-metrics-0.1.0";

/** Índices de MediaPipe Pose (33 puntos). */
export const LM = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
  lKnee: 25,
  rKnee: 26,
  lAnkle: 27,
  rAnkle: 28,
} as const;

export type Landmark = { x: number; y: number; v: number };
export type PoseFrame = { t: number; lm: Landmark[] | null }; // t en segundos; null = sin jugador
export type CameraView = "back" | "side" | "front" | "other";
export type MetricKind = "measured" | "estimated" | "not_evaluable";
export type Metric = { code: string; value: number | null; unit: string; kind: MetricKind; confidence: number; frames: number; note?: string };

/** Media pista de pádel: 10 m de ancho × 10 m del fondo a la red. */
export const HALF_COURT = { width: 10, depth: 10 };

export type Calibration = {
  /** Esquinas en la imagen (0–1): fondo izquierda, fondo derecha, red derecha, red izquierda. */
  corners: [Point, Point, Point, Point];
};

const CORE = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle];
const MIN_VIS = 0.5;

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Pasa a píxeles para que los ángulos respeten la proporción del vídeo. */
function toPx(l: Landmark, w: number, h: number): Point {
  return { x: l.x * w, y: l.y * h };
}

export type QualityReport = {
  frames: number;
  framesWithPlayer: number;
  playerRatio: number;
  meanVisibility: number;
  fps: number;
  resolutionOk: boolean;
  usable: boolean;
  problems: ("no_player" | "player_partially_visible" | "low_visibility" | "low_fps" | "low_resolution" | "too_short")[];
};

/**
 * Control de calidad. No hay duración mínima ni calidad mínima: cualquier vídeo en el que
 * aparezca el jugador se analiza. Los «problems» son solo avisos de que la precisión puede ser menor.
 */
export function qualityReport(frames: PoseFrame[], width: number, height: number, durationSeconds: number): QualityReport {
  const withPlayer = frames.filter((f) => f.lm && CORE.every((i) => (f.lm![i]?.v ?? 0) >= MIN_VIS));
  const vis = frames.filter((f) => f.lm).map((f) => mean(CORE.map((i) => f.lm![i]?.v ?? 0)));
  const fps = durationSeconds > 0 ? frames.length / durationSeconds : 0;
  const problems: QualityReport["problems"] = [];
  const ratio = frames.length ? withPlayer.length / frames.length : 0;
  if (frames.every((f) => !f.lm)) problems.push("no_player");
  else if (ratio < 0.6) problems.push("player_partially_visible");
  if (vis.length && mean(vis) < 0.6) problems.push("low_visibility");
  if (fps < 5) problems.push("low_fps");
  const resolutionOk = Math.min(width, height) >= 480;
  if (!resolutionOk) problems.push("low_resolution");
  return {
    frames: frames.length,
    framesWithPlayer: withPlayer.length,
    playerRatio: round(ratio, 3),
    meanVisibility: round(vis.length ? mean(vis) : 0, 3),
    fps: round(fps, 1),
    resolutionOk,
    usable: !problems.includes("no_player"),
    problems,
  };
}

/** Confianza de una métrica: cuántos fotogramas válidos (hasta 150) y su visibilidad media. */
function confidenceOf(n: number, vis: number): number {
  return round(Math.min(1, n / 150) * Math.min(1, Math.max(0, vis)), 3);
}

const notEvaluable = (code: string, unit: string, note: string): Metric => ({ code, value: null, unit, kind: "not_evaluable", confidence: 0, frames: 0, note });

/**
 * Calcula las métricas de un vídeo. Qué se puede medir depende del ángulo de cámara:
 * - Desde detrás (o delante): base de apoyo, giro de hombros, equilibrio lateral.
 * - De lado: flexión de rodillas e inclinación del tronco se ven sin escorzo.
 */
export function computeMetrics(
  frames: PoseFrame[],
  opts: { width: number; height: number; view: CameraView; calibration?: Calibration | null },
): Metric[] {
  const { width: W, height: H, view } = opts;
  const valid = frames.filter((f) => f.lm && CORE.every((i) => (f.lm![i]?.v ?? 0) >= MIN_VIS)) as { t: number; lm: Landmark[] }[];
  const n = valid.length;
  const vis = mean(valid.map((f) => mean(CORE.map((i) => f.lm[i]!.v))));
  const conf = confidenceOf(n, vis);
  // Sin mínimo de fotogramas: basta con que el jugador aparezca entero una vez
  // (con pocos fotogramas la fiabilidad baja y el dato pesa menos en la evaluación).
  if (n < 1) {
    return [
      "knee_flexion_p90",
      "stance_width_ratio",
      "trunk_lean_mean",
      "balance_offset",
      "shoulder_turn_p90",
      "movement_m_per_min",
      "court_depth_mean",
    ].map((c) => notEvaluable(c, "", "El jugador no aparece entero en ningún fotograma"));
  }
  const P = (f: { lm: Landmark[] }, i: number) => toPx(f.lm[i]!, W, H);
  const frontal = view === "back" || view === "front";
  const out: Metric[] = [];

  // Flexión de rodillas (180 − ángulo cadera-rodilla-tobillo), la pierna más flexionada en cada fotograma
  const flex = valid.map((f) =>
    Math.max(180 - angleAt(P(f, LM.lHip), P(f, LM.lKnee), P(f, LM.lAnkle)), 180 - angleAt(P(f, LM.rHip), P(f, LM.rKnee), P(f, LM.rAnkle))),
  ).filter(Number.isFinite);
  out.push({
    code: "knee_flexion_p90",
    value: round(percentile(flex, 90), 1),
    unit: "°",
    kind: view === "side" ? "measured" : "estimated",
    confidence: view === "side" ? conf : round(conf * 0.6, 3),
    frames: flex.length,
    note: view === "side" ? undefined : "Desde detrás la flexión se ve en escorzo: valor estimado",
  });

  // Base de apoyo: distancia entre tobillos / anchura de hombros (plano frontal)
  if (frontal) {
    const ratios = valid.map((f) => dist(P(f, LM.lAnkle), P(f, LM.rAnkle)) / dist(P(f, LM.lShoulder), P(f, LM.rShoulder))).filter((x) => Number.isFinite(x) && x < 6);
    out.push({ code: "stance_width_ratio", value: round(mean(ratios), 2), unit: "×", kind: "measured", confidence: conf, frames: ratios.length });
  } else {
    out.push(notEvaluable("stance_width_ratio", "×", "La base de apoyo se mide grabando desde detrás"));
  }

  // Inclinación del tronco (cadera → hombros) respecto a la vertical
  const lean = valid.map((f) => leanFromVertical(mid(P(f, LM.lHip), P(f, LM.rHip)), mid(P(f, LM.lShoulder), P(f, LM.rShoulder))));
  out.push({ code: "trunk_lean_mean", value: round(mean(lean), 1), unit: "°", kind: "measured", confidence: conf, frames: lean.length, note: frontal ? "Inclinación lateral (plano frontal)" : "Inclinación hacia delante (plano lateral)" });

  // Equilibrio: desplazamiento horizontal de la cadera respecto al centro de los apoyos, relativo al tronco
  const offsets = valid.map((f) => {
    const hip = mid(P(f, LM.lHip), P(f, LM.rHip));
    const base = mid(P(f, LM.lAnkle), P(f, LM.rAnkle));
    const torso = dist(hip, mid(P(f, LM.lShoulder), P(f, LM.rShoulder)));
    return Math.abs(hip.x - base.x) / torso;
  }).filter(Number.isFinite);
  out.push({ code: "balance_offset", value: round(mean(offsets), 3), unit: "", kind: "estimated", confidence: round(conf * 0.8, 3), frames: offsets.length, note: "El centro de masas se aproxima por el centro de la cadera" });

  // Giro de hombros: escorzo de la línea de hombros respecto a su anchura máxima (vista frontal)
  if (frontal) {
    const widths = valid.map((f) => dist(P(f, LM.lShoulder), P(f, LM.rShoulder)));
    const wmax = percentile(widths, 98);
    const turns = widths.map((w) => (Math.acos(Math.min(1, w / wmax)) * 180) / Math.PI);
    out.push({ code: "shoulder_turn_p90", value: round(percentile(turns, 90), 1), unit: "°", kind: "estimated", confidence: round(conf * 0.7, 3), frames: turns.length, note: "Giro estimado por el escorzo de los hombros" });
  } else {
    out.push(notEvaluable("shoulder_turn_p90", "°", "El giro de hombros se estima grabando desde detrás"));
  }

  // Desplazamientos y posición en pista: necesitan la calibración de la pista
  const cal = opts.calibration;
  const hgr = cal ? homography(cal.corners.map((c) => ({ x: c.x * W, y: c.y * H })), [
    { x: 0, y: 0 },
    { x: HALF_COURT.width, y: 0 },
    { x: HALF_COURT.width, y: HALF_COURT.depth },
    { x: 0, y: HALF_COURT.depth },
  ]) : null;
  if (hgr) {
    const feet = valid.map((f) => ({ t: f.t, p: applyHomography(hgr, mid(P(f, LM.lAnkle), P(f, LM.rAnkle))) }));
    // Suavizado (media móvil de 5) para no sumar el temblor de la detección
    const smooth = feet.map((_, i) => {
      const win = feet.slice(Math.max(0, i - 2), i + 3);
      return { t: feet[i]!.t, x: mean(win.map((w) => w.p.x)), y: mean(win.map((w) => w.p.y)) };
    });
    let meters = 0;
    for (let i = 1; i < smooth.length; i++) {
      const d = Math.hypot(smooth[i]!.x - smooth[i - 1]!.x, smooth[i]!.y - smooth[i - 1]!.y);
      if (d < 3) meters += d; // saltos mayores = error de detección
    }
    const minutes = (smooth.at(-1)!.t - smooth[0]!.t) / 60;
    out.push({ code: "movement_m_per_min", value: minutes > 0 ? round(meters / minutes, 1) : null, unit: "m/min", kind: minutes > 0 ? "measured" : "not_evaluable", confidence: conf, frames: smooth.length });
    out.push({ code: "court_depth_mean", value: round(mean(smooth.map((s) => s.y)), 2), unit: "m", kind: "measured", confidence: conf, frames: smooth.length, note: "Metros desde el fondo de la pista" });
  } else {
    out.push(notEvaluable("movement_m_per_min", "m/min", "Marca las 4 esquinas de la pista para medir desplazamientos"));
    out.push(notEvaluable("court_depth_mean", "m", "Marca las 4 esquinas de la pista para medir la posición"));
  }
  return out;
}

/** Comprime el esqueleto para guardarlo: solo los puntos útiles, con 3 decimales. */
export function compressPose(frames: PoseFrame[], maxFrames = 600): { t: number; p: number[] | null }[] {
  const step = Math.max(1, Math.ceil(frames.length / maxFrames));
  const keep = Object.values(LM);
  return frames
    .filter((_, i) => i % step === 0)
    .map((f) => ({ t: round(f.t, 2), p: f.lm ? keep.flatMap((i) => [round(f.lm![i]!.x, 3), round(f.lm![i]!.y, 3), round(f.lm![i]!.v, 2)]) : null }));
}

/**
 * Endereza una toma grabada torcida: gira los puntos (y las esquinas de la pista) alrededor del
 * centro de la imagen. `degrees` es lo que hay que girar para que la toma quede recta
 * (positivo = sentido horario en pantalla).
 */
export function levelFrames(frames: PoseFrame[], degrees: number, width: number, height: number): PoseFrame[] {
  if (!degrees) return frames;
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const cx = width / 2;
  const cy = height / 2;
  const rot = (p: Landmark): Landmark => {
    const x = p.x * width - cx;
    const y = p.y * height - cy;
    return { x: (x * cos - y * sin + cx) / width, y: (x * sin + y * cos + cy) / height, v: p.v };
  };
  return frames.map((f) => ({ t: f.t, lm: f.lm ? f.lm.map(rot) : null }));
}

/** Ángulo (grados) para enderezar a partir de una línea que debería ser horizontal (p. ej. el fondo de la pista). */
export function levelFromLine(a: { x: number; y: number }, b: { x: number; y: number }, width: number, height: number): number {
  const deg = (Math.atan2((b.y - a.y) * height, (b.x - a.x) * width) * 180) / Math.PI;
  // La línea puede ir en cualquier sentido: se usa el giro más pequeño
  const norm = ((deg + 90) % 180 + 180) % 180 - 90;
  return Math.round(-norm * 10) / 10 || 0;
}

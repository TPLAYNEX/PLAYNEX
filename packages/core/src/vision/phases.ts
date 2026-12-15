/**
 * PuntoLab Vision · el golpe completo: ANTES, DURANTE y DESPUÉS del impacto.
 *
 * Para cada golpe del vídeo (cada impacto encontrado) se mira:
 *  ANTES (desplazamiento y preparación)
 *   - pre_step:        paso hacia la bola: cuánto avanza el pie que más se mueve en el sentido del golpe
 *                      en los 0,6 s anteriores al impacto (p. ej. el paso adelante de la volea).
 *   - pre_split_step:  split-step: pequeño salto con los dos pies a la vez antes de salir a la bola.
 *   - pre_feet_set_s:  llegar a tiempo: segundos entre que los pies se colocan (dejan de moverse) y el impacto.
 *   - pre_knee_load:   carga de piernas: la flexión de rodillas máxima mientras prepara el golpe.
 *  DURANTE (impacto)
 *   - contact_stance:  apertura de los apoyos en el impacto (si ha dado el paso, los pies están separados).
 *   - contact_balance: peso hacia el golpe: la cadera adelantada respecto al centro de los apoyos.
 *  DESPUÉS (terminación y recuperación)
 *   - post_balance:    equilibrio al terminar: la cadera se mantiene sobre los apoyos (cuanto menos, mejor).
 *   - post_recovery:   recuperación: se mueve para volver a su sitio tras golpear.
 *   - post_ready_s:    segundos hasta tener la pala otra vez delante del cuerpo, lista para la siguiente.
 *
 * Todo en «largos de tronco» (hombros → cadera) para que no dependa de la distancia a la cámara.
 * Lo que va hacia delante o hacia atrás solo se ve bien de lado; desde detrás o de frente esas medidas
 * no se dan o salen como estimadas, y la fiabilidad del análisis lo refleja.
 */
import { angleAt, dist, mean, mid, type Point } from "./geometry";
import { LM, type CameraView, type Landmark, type Metric, type PoseFrame } from "./metrics";
import type { Contact } from "./strokes";

type Full = { t: number; lm: Landmark[] };
const MIN_VIS = 0.5;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const BODY = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle];

/** Códigos de las medidas de las fases del golpe, en orden: antes, durante y después. */
export const PHASE_METRICS = {
  before: ["pre_step", "pre_split_step", "pre_feet_set_s", "pre_knee_load"],
  during: ["contact_stance", "contact_balance"],
  after: ["post_balance", "post_recovery", "post_ready_s"],
} as const;

export type StrokePhases = {
  step: number | null;
  split: number | null;
  feetSet: number | null;
  kneeLoad: number | null;
  stance: number | null;
  balance: number | null;
  postBalance: number | null;
  recovery: number | null;
  ready: number | null;
};

const visible = (f: PoseFrame): f is Full => Boolean(f.lm) && BODY.every((i) => (f.lm![i]?.v ?? 0) >= MIN_VIS);

/** Fases de un golpe concreto. null si el jugador no se ve entero alrededor del impacto. */
export function phasesOf(frames: PoseFrame[], c: Contact, width: number, height: number): StrokePhases | null {
  const at = frames[c.index];
  if (!at || !visible(at)) return null;
  const P = (f: Full, i: number): Point => ({ x: f.lm[i]!.x * width, y: f.lm[i]!.y * height });
  const hip = (f: Full) => mid(P(f, LM.lHip), P(f, LM.rHip));
  const base = (f: Full) => mid(P(f, LM.lAnkle), P(f, LM.rAnkle));
  const torsoOf = (f: Full) => dist(mid(P(f, LM.lShoulder), P(f, LM.rShoulder)), hip(f));
  const torso = torsoOf(at);
  if (!(torso > 0)) return null;
  const range = (from: number, to: number) => frames.filter((f) => f.t >= c.t + from && f.t <= c.t + to).filter(visible);
  const w = c.arm === "left" ? LM.lWrist : LM.rWrist;

  // Sentido del golpe: hacia dónde va la muñeca en el impacto (±0,1 s); si no se ve, hacia donde mira el cuerpo
  const near = frames.filter((f) => f.lm && Math.abs(f.t - c.t) <= 0.12 && (f.lm[w]?.v ?? 0) >= MIN_VIS) as Full[];
  const dx = near.length >= 2 ? P(near.at(-1)!, w).x - P(near[0]!, w).x : 0;
  const dir = Math.sign(dx) || Math.sign(P(at, w).x - hip(at).x) || 1;

  const before = range(-1.2, 0);
  const prep = before.filter((f) => f.t >= c.t - 0.6);
  const after = range(0, 1.2);

  // ANTES · paso hacia la bola: avance del pie que más se adelanta en los 0,6 s previos
  let step: number | null = null;
  if (prep.length >= 2) {
    const s = prep[0]!;
    const adv = [LM.lAnkle, LM.rAnkle].map((a) => ((P(at, a).x - P(s, a).x) * dir) / torso);
    step = round(Math.max(...adv), 2);
  }

  // ANTES · split-step: los dos tobillos suben a la vez (la imagen crece hacia abajo: subir = y menor)
  let split: number | null = null;
  const hopWin = before.filter((f) => f.t <= c.t - 0.2);
  if (hopWin.length >= 4) {
    const feetY = (f: Full) => [P(f, LM.lAnkle).y, P(f, LM.rAnkle).y];
    const ground = Math.max(...hopWin.map((f) => Math.max(...feetY(f))));
    // altura del pie más bajo (los dos en el aire a la vez)
    split = round(Math.max(...hopWin.map((f) => (ground - Math.max(...feetY(f))) / torso)), 2);
  }

  // ANTES · pies colocados: último instante antes del impacto en que los pies aún se desplazaban rápido
  let feetSet: number | null = null;
  if (before.length >= 3) {
    let lastMove: number | null = null;
    for (let k = 1; k < before.length; k++) {
      const a = before[k - 1]!;
      const b = before[k]!;
      const dt = b.t - a.t;
      if (dt <= 0) continue;
      const speed = dist(base(a), base(b)) / torso / dt;
      if (speed > 1.2) lastMove = b.t;
    }
    feetSet = round(lastMove === null ? c.t - before[0]!.t : Math.max(0, c.t - lastMove), 2);
  }

  // ANTES · carga de piernas: flexión máxima de rodillas preparando el golpe
  const knee = (f: Full) =>
    Math.max(180 - angleAt(P(f, LM.lHip), P(f, LM.lKnee), P(f, LM.lAnkle)), 180 - angleAt(P(f, LM.rHip), P(f, LM.rKnee), P(f, LM.rAnkle)));
  const kneeLoad = prep.length ? round(Math.max(...prep.map(knee)), 1) : null;

  // DURANTE · apertura de apoyos y peso hacia el golpe
  const stance = round(Math.abs(P(at, LM.lAnkle).x - P(at, LM.rAnkle).x) / torso, 2);
  const balance = round(((hip(at).x - base(at).x) * dir) / torso, 2);

  // DESPUÉS · equilibrio al terminar (0,5 s), recuperación y pala lista
  const finish = after.filter((f) => f.t <= c.t + 0.5);
  const postBalance = finish.length >= 2 ? round(mean(finish.map((f) => Math.abs(hip(f).x - base(f).x) / torsoOf(f))), 2) : null;
  const rec = after.filter((f) => f.t >= c.t + 0.2);
  const recovery = rec.length >= 2 ? round(Math.max(...rec.map((f) => dist(hip(f), hip(rec[0]!)))) / torso, 2) : null;
  let ready: number | null = null;
  const later = frames.filter((f) => f.t > c.t + 0.15 && f.t <= c.t + 1.5 && f.lm && (f.lm[w]?.v ?? 0) >= MIN_VIS && visible(f)) as Full[];
  if (later.length >= 2) {
    const back = later.find((f) => {
      const sh = mid(P(f, LM.lShoulder), P(f, LM.rShoulder));
      const hp = hip(f);
      const wr = P(f, w);
      const tor = torsoOf(f);
      // muñeca entre hombros y cadera y cerca del centro del cuerpo: pala delante, lista
      return wr.y >= sh.y - 0.2 * tor && wr.y <= hp.y + 0.1 * tor && Math.abs(wr.x - hp.x) <= 0.9 * tor;
    });
    ready = back ? round(back.t - c.t, 2) : round(later.at(-1)!.t - c.t, 2);
  }

  return { step, split, feetSet, kneeLoad, stance, balance, postBalance, recovery, ready };
}

/**
 * Medidas de las fases del golpe (antes, durante y después): media de todos los golpes del vídeo.
 * Lo de delante/atrás (paso, peso, apertura de apoyos) solo se mide de lado; desde detrás o de frente
 * no se da. La carga de piernas y el split-step desde detrás o de frente son estimaciones.
 */
export function phaseMetrics(frames: PoseFrame[], contacts: Contact[], opts: { width: number; height: number; view: CameraView }): Metric[] {
  const all = contacts.map((c) => phasesOf(frames, c, opts.width, opts.height)).filter((x): x is StrokePhases => Boolean(x));
  const side = opts.view === "side";
  const n = all.length;
  const conf = round(Math.min(1, n / 3) * 0.8, 3);
  const note = n > 1 ? `Media de ${n} golpes` : undefined;
  const ne = (code: string, unit: string, why: string): Metric => ({ code, value: null, unit, kind: "not_evaluable", confidence: 0, frames: 0, note: why });
  const m = (code: string, unit: string, values: (number | null)[], kind: "measured" | "estimated", extra?: string): Metric => {
    const vs = values.filter((v): v is number => v !== null && Number.isFinite(v));
    if (!vs.length) return ne(code, unit, n ? "No se ve bien esta fase del golpe" : "No se ha encontrado ningún golpe con el jugador entero");
    const c = kind === "measured" ? conf : round(conf * 0.6, 3);
    return { code, value: round(mean(vs), 2), unit, kind, confidence: c, frames: vs.length, note: [note, extra].filter(Boolean).join(". ") || undefined };
  };
  const sideOnly = "Se mide grabando de lado";
  return [
    side ? m("pre_step", "×", all.map((p) => p.step), "measured", "Avance del pie hacia la bola en largos de tronco") : ne("pre_step", "×", sideOnly),
    m("pre_split_step", "×", all.map((p) => p.split), side ? "measured" : "estimated", "Altura del salto de ajuste en largos de tronco"),
    m("pre_feet_set_s", "s", all.map((p) => p.feetSet), side ? "measured" : "estimated", "Tiempo con los pies colocados antes de golpear"),
    m("pre_knee_load", "°", all.map((p) => p.kneeLoad), side ? "measured" : "estimated"),
    side ? m("contact_stance", "×", all.map((p) => p.stance), "measured", "Separación de los pies en el impacto") : ne("contact_stance", "×", sideOnly),
    side ? m("contact_balance", "×", all.map((p) => p.balance), "measured", "Cadera adelantada respecto a los apoyos (positivo = peso hacia el golpe)") : ne("contact_balance", "×", sideOnly),
    m("post_balance", "×", all.map((p) => p.postBalance), side ? "measured" : "estimated", "Separación de la cadera respecto a los apoyos al terminar (menos = más equilibrio)"),
    m("post_recovery", "×", all.map((p) => p.recovery), "estimated", "Movimiento para recolocarse tras golpear"),
    m("post_ready_s", "s", all.map((p) => p.ready), "estimated", "Tiempo hasta tener la pala lista delante del cuerpo"),
  ];
}

export type StrokeMoment = "visual" | "before" | "during" | "after" | "general";

/** A qué momento del golpe pertenece cada medida (para agruparlas en el informe). */
export function metricMoment(code: string): StrokeMoment {
  if (code.startsWith("ai_")) return "visual";
  if ((PHASE_METRICS.before as readonly string[]).includes(code) || code === "swing_preparation_s") return "before";
  if ((PHASE_METRICS.after as readonly string[]).includes(code) || code === "swing_follow") return "after";
  if (code.startsWith("contact_") || code.startsWith("swing_")) return "during";
  return "general";
}

export const MOMENT_ORDER: readonly StrokeMoment[] = ["visual", "before", "during", "after", "general"];

/**
 * GNOHUB V3 · plan de imágenes (laboratorio).
 *
 * Combina la secuencia general (las hojas actuales, para el ritmo) con RECORTES del jugador en los
 * fotogramas clave y AMPLIACIONES de la zona de la pala en el impacto, sacados del vídeo original
 * con el esqueleto ya guardado. Así se ve con detalle lo que hoy llega a ~190 px por fotograma, y
 * se sabe cuántos tokens cuesta cada imagen ANTES de enviarla.
 * No presupone el contacto exacto: la ampliación del impacto incluye el fotograma anterior y el
 * posterior, y el impacto se valora entre ellos.
 */
import { LM, type Landmark, type PoseFrame } from "./metrics";

/** Tokens de una imagen con detalle alto (misma regla que usa el laboratorio). No amplía imágenes pequeñas. */
export function imageTokens(w: number, h: number): number {
  let W = w;
  let H = h;
  const fit = Math.min(1, 2048 / Math.max(W, H));
  W *= fit;
  H *= fit;
  const short = Math.min(W, H);
  if (short > 768) {
    W *= 768 / short;
    H *= 768 / short;
  }
  return 85 + 170 * Math.ceil(W / 512) * Math.ceil(H / 512);
}

/** Tamaño con el que el modelo ve realmente una imagen (tras su reducción). */
export function seenSize(w: number, h: number): { w: number; h: number } {
  let W = w;
  let H = h;
  const fit = Math.min(1, 2048 / Math.max(W, H));
  W *= fit;
  H *= fit;
  const short = Math.min(W, H);
  if (short > 768) {
    W *= 768 / short;
    H *= 768 / short;
  }
  return { w: Math.round(W), h: Math.round(H) };
}

export type Box = { x: number; y: number; w: number; h: number };
export type PlannedImage = { role: string; t: number; box: Box; outW: number; outH: number; tokens: number; /** Alto del jugador tal como lo ve el modelo (px). */ playerSeenPx: number | null };

const BODY = [LM.nose, LM.lShoulder, LM.rShoulder, LM.lElbow, LM.rElbow, LM.lWrist, LM.rWrist, LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle];

export function nearestFrame(pose: PoseFrame[], t: number): PoseFrame | null {
  let best: PoseFrame | null = null;
  for (const f of pose) if (f.lm && (!best || Math.abs(f.t - t) < Math.abs(best.t - t))) best = f;
  return best;
}

const visible = (lm: Landmark[]) => BODY.map((i) => lm[i]).filter((p): p is Landmark => Boolean(p) && p!.v >= 0.5);

/**
 * Caja del jugador (píxeles del vídeo original) con margen, ampliada por arriba para la pala
 * (un antebrazo y medio) y con proporción 3:4. null si no se ve el cuerpo.
 */
export function playerBox(lm: Landmark[], vw: number, vh: number, margin = 0.15): Box | null {
  const pts = visible(lm);
  if (pts.length < 6) return null;
  let x0 = Math.min(...pts.map((p) => p.x)) * vw;
  let x1 = Math.max(...pts.map((p) => p.x)) * vw;
  let y0 = Math.min(...pts.map((p) => p.y)) * vh;
  let y1 = Math.max(...pts.map((p) => p.y)) * vh;
  const bodyH = y1 - y0;
  y0 -= bodyH * 0.35; // la pala puede quedar por encima de la cabeza
  const mw = (x1 - x0) * margin;
  const mh = (y1 - y0) * margin;
  x0 -= mw;
  x1 += mw;
  y0 -= mh;
  y1 += mh * 0.5;
  // Proporción 3:4 (vertical), centrada
  let w = x1 - x0;
  let h = y1 - y0;
  if (w / h < 0.75) {
    const nw = h * 0.75;
    x0 -= (nw - w) / 2;
    w = nw;
  } else {
    const nh = w / 0.75;
    y0 -= (nh - h) / 2;
    h = nh;
  }
  return clampBox({ x: x0, y: y0, w, h }, vw, vh);
}

/** Zona de la pala en el impacto: cuadrado centrado en la muñeca de la mano de la pala. */
export function racketBox(lm: Landmark[], hand: "right" | "left", vw: number, vh: number): Box | null {
  const wrist = lm[hand === "right" ? LM.rWrist : LM.lWrist];
  const elbow = lm[hand === "right" ? LM.rElbow : LM.lElbow];
  if (!wrist || wrist.v < 0.5) return null;
  const fore = elbow && elbow.v >= 0.5 ? Math.hypot((wrist.x - elbow.x) * vw, (wrist.y - elbow.y) * vh) : vh * 0.08;
  const side = Math.max(fore * 3.2, vh * 0.12); // pala ≈ 1,5-2 antebrazos desde la muñeca, más la pelota
  return clampBox({ x: wrist.x * vw - side / 2, y: wrist.y * vh - side / 2, w: side, h: side }, vw, vh);
}

function clampBox(b: Box, vw: number, vh: number): Box {
  const w = Math.min(b.w, vw);
  const h = Math.min(b.h, vh);
  const x = Math.min(Math.max(0, b.x), vw - w);
  const y = Math.min(Math.max(0, b.y), vh - h);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/**
 * Tamaño de salida: el recorte se reduce (nunca se amplía) hasta `maxShort` en el lado corto y
 * `maxLong` en el largo, para que cueste 4 bloques de 512 (765 tokens) y no 6.
 */
function outSize(b: Box, maxShort: number, maxLong = maxShort) {
  const s = Math.min(1, maxShort / Math.min(b.w, b.h), maxLong / Math.max(b.w, b.h));
  return { outW: Math.round(b.w * s), outH: Math.round(b.h * s) };
}

/** Fotogramas clave por su tiempo relativo al impacto (s): de la espera a la recuperación. */
export const KEY_TIMES = [
  { role: "espera", dt: -0.6 },
  { role: "preparación", dt: -0.4 },
  { role: "final del armado", dt: -0.2 },
  { role: "aceleración", dt: -0.1 },
  { role: "antes del impacto", dt: -0.033 },
  { role: "impacto", dt: 0 },
  { role: "después del impacto", dt: 0.067 },
  { role: "recuperación", dt: 0.3 },
] as const;

export type ImagePlan = { images: PlannedImage[]; overviewTokens: number; cropTokens: number; zoomTokens: number; totalTokens: number; missing: string[]; quality: number };

/**
 * Plan completo: hojas generales + recortes del jugador + ampliaciones del impacto (anterior,
 * impacto y posterior). Los fotogramas fuera del vídeo o sin esqueleto se anotan en `missing`
 * (no se inventan). `quality` es el factor Q (0,6-1) para la confianza.
 */
export function planImages(o: { pose: PoseFrame[]; videoW: number; videoH: number; impactT: number; hand: "right" | "left"; duration: number; overviewSheets: { w: number; h: number }[]; fps?: number }): ImagePlan {
  const images: PlannedImage[] = [];
  const missing: string[] = [];
  const fps = o.fps ?? 30;
  for (const k of KEY_TIMES) {
    const t = o.impactT + k.dt;
    if (t < 0 || t > o.duration) {
      missing.push(`${k.role}: fuera del vídeo`);
      continue;
    }
    const f = nearestFrame(o.pose, t);
    const box = f?.lm && Math.abs(f.t - t) <= 1.5 / fps ? playerBox(f.lm, o.videoW, o.videoH) : null;
    if (!box) {
      missing.push(`${k.role}: sin esqueleto`);
      continue;
    }
    const s = outSize(box, 768, 1024);
    const seen = seenSize(s.outW, s.outH);
    images.push({ role: k.role, t: Math.round(k.dt * 1000) / 1000, box, ...s, tokens: imageTokens(s.outW, s.outH), playerSeenPx: Math.round(seen.h * 0.78) });
  }
  for (const dt of [-1 / fps, 0, 1 / fps]) {
    const f = nearestFrame(o.pose, o.impactT + dt);
    const box = f?.lm ? racketBox(f.lm, o.hand, o.videoW, o.videoH) : null;
    if (!box) {
      missing.push(`ampliación del impacto ${dt > 0 ? "posterior" : dt < 0 ? "anterior" : ""}: sin muñeca visible`.replace(/ +:/, ":"));
      continue;
    }
    const s = outSize(box, 512);
    images.push({ role: dt === 0 ? "ampliación del impacto" : dt < 0 ? "ampliación anterior al impacto" : "ampliación posterior al impacto", t: Math.round(dt * 1000) / 1000, box, ...s, tokens: imageTokens(s.outW, s.outH), playerSeenPx: null });
  }
  const overviewTokens = o.overviewSheets.reduce((a, s) => a + imageTokens(s.w, s.h), 0);
  const cropTokens = images.filter((i) => i.playerSeenPx !== null).reduce((a, i) => a + i.tokens, 0);
  const zoomTokens = images.filter((i) => i.playerSeenPx === null).reduce((a, i) => a + i.tokens, 0);
  // Q: tamaño del jugador visto y fotogramas clave disponibles (la nitidez se mide en el navegador)
  const crops = images.filter((i) => i.playerSeenPx !== null);
  const sizeQ = crops.length ? Math.min(1, crops.reduce((a, i) => a + i.playerSeenPx!, 0) / crops.length / 600) : 0;
  const coverQ = crops.length / KEY_TIMES.length;
  const quality = Math.round(Math.max(0.6, Math.min(1, 0.6 + 0.25 * sizeQ + 0.15 * coverQ)) * 100) / 100;
  return { images, overviewTokens, cropTokens, zoomTokens, totalTokens: overviewTokens + cropTokens + zoomTokens, missing, quality };
}

/** Resolución efectiva actual: cada fotograma de una hoja de 4 × 3 celdas, tal como lo ve el modelo. */
export function sheetCellSeen(cellW: number, cellH: number, cols = 4, rows = 3): { w: number; h: number } {
  const s = seenSize(cellW * cols, cellH * rows);
  return { w: Math.round(s.w / cols), h: Math.round(s.h / rows) };
}

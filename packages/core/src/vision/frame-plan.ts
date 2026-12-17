/**
 * GNOHUB · qué fotogramas se envían a la IA.
 *
 * Antes: siempre 48 (12 del vídeo completo + 36 cada 1/18 s alrededor del impacto). En un vídeo de
 * 1,2 s a 30 FPS (36 fotogramas originales) eso pedía instantes fuera del vídeo o entre dos
 * fotogramas reales: muchos salían REPETIDOS.
 *
 * Ahora:
 *  - Solo instantes de fotogramas ORIGINALES (múltiplos de 1/fps) y sin repetir.
 *  - Nunca más que los que tiene el vídeo.
 *  - Entre 16 y 24 para un golpe corto (si el vídeo tiene menos, todos).
 *  - Más densidad alrededor del impacto (en ±0,15 s, todos los originales hasta 30 FPS) y el resto repartido
 *    por la preparación (antes) y la terminación y recuperación (después), sin cortar las fases:
 *    desde hasta 1,2 s antes del impacto hasta 0,8 s después (o el principio/fin del vídeo).
 */
export type PlannedFrame = { index: number; time: number; rel: number; impact: boolean; label: string };
export type FramePlan = {
  fps: number;
  duration: number;
  originals: number;
  window: { from: number; to: number };
  frames: PlannedFrame[];
};

export const FRAME_PLAN = { min: 16, max: 24, before: 1.2, after: 0.8, dense: 0.15 } as const;

const fmtRel = (rel: number) => {
  if (Math.abs(rel) < 1e-9) return "IMPACTO";
  const s = Math.abs(rel).toFixed(2).replace(".", ",");
  return `${rel < 0 ? "-" : "+"}${s} s`;
};

/** Elige los fotogramas originales que verá la IA. */
export function planFrames(input: { duration: number; fps: number; impactT: number; max?: number }): FramePlan {
  const fps = Math.max(1, Math.min(240, Math.round(input.fps) || 30));
  const duration = Math.max(0, input.duration);
  const originals = Math.max(1, Math.floor(duration * fps + 1e-6));
  const last = originals - 1;
  const max = Math.max(1, Math.min(input.max ?? FRAME_PLAN.max, originals));
  const impact = Math.max(0, Math.min(last, Math.round(input.impactT * fps)));
  const from = Math.max(0, impact - Math.round(FRAME_PLAN.before * fps));
  const to = Math.min(last, impact + Math.round(FRAME_PLAN.after * fps));
  const inWindow = to - from + 1;

  const chosen = new Set<number>();
  if (inWindow <= max) {
    for (let i = from; i <= to; i++) chosen.add(i);
  } else {
    // 1) Todos los originales alrededor del impacto (zona densa)
    // (a más de 30 FPS, uno de cada fps/30 para no gastar todo el presupuesto aquí)
    const d = Math.round(FRAME_PLAN.dense * fps);
    const step = Math.max(1, Math.round(fps / 30));
    chosen.add(impact);
    for (let k = step; k <= d; k += step) {
      if (impact - k >= from) chosen.add(impact - k);
      if (impact + k <= to) chosen.add(impact + k);
    }
    // 2) Siempre el principio y el final de la ventana (fases completas)
    chosen.add(from);
    chosen.add(to);
    // 3) El resto, repartido: 60 % antes (preparación, carga, armado) y 40 % después (terminación y recuperación)
    const left = Math.max(0, max - chosen.size);
    const nBefore = Math.round(left * 0.6);
    const nAfter = left - nBefore;
    const spread = (a: number, b: number, n: number) => {
      if (n <= 0 || b < a) return;
      for (let k = 1; k <= n; k++) chosen.add(Math.round(a + ((b - a) * k) / (n + 1)));
    };
    spread(from, Math.max(from, impact - d - 1), nBefore);
    spread(Math.min(to, impact + d + 1), to, nAfter);
    // Si al redondear coincidieron, se completa con los huecos más grandes
    while (chosen.size < max) {
      const s = [...chosen].sort((a, b) => a - b);
      let gap = 0;
      let at = -1;
      for (let i = 1; i < s.length; i++) if (s[i]! - s[i - 1]! > gap) [gap, at] = [s[i]! - s[i - 1]!, i];
      if (gap < 2) break;
      chosen.add(Math.round((s[at]! + s[at - 1]!) / 2));
    }
  }
  const frames = [...chosen]
    .sort((a, b) => a - b)
    .slice(0, Math.max(max, chosen.size))
    .map((index) => {
      const rel = Math.round(((index - impact) / fps) * 1000) / 1000;
      return { index, time: index / fps, rel, impact: index === impact, label: fmtRel(rel) };
    });
  return { fps, duration, originals, window: { from: from / fps, to: to / fps }, frames };
}

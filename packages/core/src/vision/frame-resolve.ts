/**
 * GNOHUB V3 · elección de fotogramas REALES distintos para los recortes.
 *
 * Problema observado: en un vídeo con fotogramas a intervalos distintos de 1/30 s (25/24 fps o
 * fotogramas variables), dos tiempos pedidos (p. ej. 0,667 y 0,700 s) caían en el mismo fotograma
 * (0,682 s) y se enviaban dos imágenes iguales con tiempos distintos: eso falsea la secuencia.
 *
 * Regla: dentro de cada serie (recortes del jugador / ampliaciones del impacto) cada imagen debe ser un
 * fotograma DISTINTO, en orden creciente de tiempo real y a ≤ `maxDevS` del tiempo pedido. Si el
 * fotograma pedido repite el anterior (mismo tiempo real o mismos píxeles), se buscan fotogramas
 * vecinos hacia delante, sin pasar el tiempo pedido del siguiente; si no hay ninguno válido, la imagen
 * se EXCLUYE. Siempre se informa el tiempo real obtenido, nunca el pedido.
 */
export type FrameTarget = { role: string; tAbs: number };
export type Probe = (seekS: number) => Promise<{ mediaTime: number | null; hash: string | null }>;
export type ResolvedFrame = { role: string; tRequested: number; seekS: number | null; tObtained: number | null; hash: string | null; adjusted: boolean; excluded: string | null };

export const FRAME_RULES = { maxDevS: 0.042, stepS: 1 / 240, maxSteps: 12, sameTimeS: 0.0005 } as const;

export const seriesOf = (role: string) => (role.startsWith("ampliación") ? "zoom" : "player");

/**
 * `onChosen` se llama justo al elegir el fotograma, cuando el vídeo AÚN está en él: permite recortar sin
 * volver a buscarlo (la mitad de búsquedas) y sin riesgo de caer en otro fotograma.
 */
export async function resolveFrames(targets: FrameTarget[], probe: Probe, o: Partial<typeof FRAME_RULES> & { onChosen?: (t: FrameTarget, f: ResolvedFrame) => Promise<void> } = {}): Promise<ResolvedFrame[]> {
  const { onChosen, ...rules } = o;
  const r = { ...FRAME_RULES, ...rules };
  const out = new Map<FrameTarget, ResolvedFrame>();
  for (const series of ["player", "zoom"]) {
    const list = targets.filter((t) => seriesOf(t.role) === series).sort((a, b) => a.tAbs - b.tAbs);
    let prev: { t: number; hash: string | null } | null = null;
    for (const [i, tg] of list.entries()) {
      const next = list[i + 1];
      // Dos imágenes de la misma serie pedidas al mismo instante no tienen sentido: se queda la primera
      if (prev && Math.abs(tg.tAbs - (list[i - 1]?.tAbs ?? -1)) < r.sameTimeS) {
        out.set(tg, { role: tg.role, tRequested: tg.tAbs, seekS: null, tObtained: null, hash: null, adjusted: false, excluded: "mismo instante pedido que la imagen anterior" });
        continue;
      }
      const isNew = (m: number, h: string | null) => !prev || (m > prev.t + r.sameTimeS && !(h !== null && h === prev.hash));
      const ok = (m: number) => Math.abs(m - tg.tAbs) <= r.maxDevS;
      let chosen: ResolvedFrame | null = null;
      let firstTime: number | null = null;
      for (let k = 0; k <= r.maxSteps; k++) {
        const seekS = tg.tAbs + k * r.stepS;
        if (k > 0 && next && seekS >= next.tAbs) break;
        if (seekS - tg.tAbs > r.maxDevS) break;
        const p = await probe(seekS);
        if (p.mediaTime === null) {
          chosen = { role: tg.role, tRequested: tg.tAbs, seekS, tObtained: null, hash: p.hash, adjusted: false, excluded: "el navegador no informa del tiempo real del fotograma" };
          break;
        }
        if (k === 0) firstTime = p.mediaTime;
        if (isNew(p.mediaTime, p.hash) && ok(p.mediaTime)) {
          chosen = { role: tg.role, tRequested: tg.tAbs, seekS, tObtained: p.mediaTime, hash: p.hash, adjusted: k > 0, excluded: null };
          break;
        }
        if (k === 0 && isNew(p.mediaTime, p.hash) && !ok(p.mediaTime)) break; // fotograma nuevo pero lejos: no se fuerza
      }
      if (!chosen) {
        chosen = { role: tg.role, tRequested: tg.tAbs, seekS: null, tObtained: firstTime, hash: null, adjusted: false, excluded: prev && firstTime !== null && firstTime <= prev.t + r.sameTimeS ? "repite el fotograma anterior y no hay un fotograma distinto cercano" : `no hay fotograma a ≤ ${Math.round(r.maxDevS * 1000)} ms del tiempo pedido` };
      }
      if (!chosen.excluded && chosen.tObtained !== null) {
        prev = { t: chosen.tObtained, hash: chosen.hash };
        if (onChosen) await onChosen(tg, chosen);
      }
      out.set(tg, chosen);
    }
  }
  return targets.map((t) => out.get(t)!);
}

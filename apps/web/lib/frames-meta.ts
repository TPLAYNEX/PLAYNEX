/**
 * Utilidades PURAS sobre las hojas de fotogramas guardadas (sin red ni IA). Se separan para que
 * rutas aisladas, como la simulación V3 del laboratorio, no carguen el módulo de OpenAI.
 */

/** Hojas del golpe a cámara lenta que se suben junto a la vista general. */
export const SLOW_SHEETS = 3;

/** Rutas de las hojas del vídeo (vista general + cámara lenta). */
export function sheetPaths(keyframesPath: string | null): string[] {
  if (!keyframesPath || !/-keys\.jpg$/.test(keyframesPath)) return [];
  return [keyframesPath, ...Array.from({ length: SLOW_SHEETS }, (_, i) => keyframesPath.replace(/-keys\.jpg$/, `-slow-${i + 1}.jpg`))];
}

/** Tamaño de un JPEG leyendo su cabecera (sin descodificarlo). */
export function jpegSize(buf: Uint8Array): { w: number; h: number } | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1]!;
    const len = (buf[i + 2]! << 8) + buf[i + 3]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (buf[i + 5]! << 8) + buf[i + 6]!, w: (buf[i + 7]! << 8) + buf[i + 8]! };
    i += 2 + len;
  }
  return null;
}

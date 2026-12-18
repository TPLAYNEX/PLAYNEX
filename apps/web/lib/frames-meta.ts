/**
 * Utilidades PURAS sobre las hojas de fotogramas guardadas (sin red ni IA), para las rutas del
 * laboratorio V3, que así no cargan ningún módulo de OpenAI. Copia deliberada de las rutas de
 * `vision-visual.ts` (no se toca el flujo de los jugadores): deben coincidir.
 */
export { jpegSize } from "@playnex/core";

/** Hojas del golpe a cámara lenta que se suben junto a la vista general (igual que vision-visual.ts). */
export const SLOW_SHEETS = 3;

/** Rutas de las hojas del vídeo (vista general + cámara lenta). */
export function sheetPaths(keyframesPath: string | null): string[] {
  if (!keyframesPath || !/-keys\.jpg$/.test(keyframesPath)) return [];
  return [keyframesPath, ...Array.from({ length: SLOW_SHEETS }, (_, i) => keyframesPath.replace(/-keys\.jpg$/, `-slow-${i + 1}.jpg`))];
}

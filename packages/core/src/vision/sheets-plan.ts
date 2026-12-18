/**
 * GNOHUB V3 · imágenes DISPONIBLES en el servidor: las hojas de fotogramas que ya guarda cada análisis
 * (vista general + cámara lenta). Los recortes del jugador necesitan el vídeo original a resolución
 * completa, que el servidor no descodifica: en este modo no se inventan y se anotan como ausentes.
 * Validación de calidad (reglas PROVISIONALES de laboratorio, pendientes de aprobar):
 *  - cada hoja debe leerse (JPEG válido) y medir al menos 600 px de lado corto, proporción 0,5–2;
 *  - hace falta la vista general y al menos una hoja a cámara lenta del golpe;
 *  - cada fotograma de la hoja, tal como lo ve el modelo, debe medir ≥ 240 px de alto.
 * Q (confianza por imagen, 0,6–1) baja cuanto menor es el fotograma visto (512 px de alto = 1).
 */
import { imageTokens, sheetCellSeen, type ImagePlan } from "./image-plan";

/** Tamaño de un JPEG leyendo su cabecera (sin descodificarlo). */
export function jpegSize(buf: Uint8Array): { w: number; h: number } | null {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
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

/** base64 sin depender de Buffer (vale en Cloudflare Workers y en Node). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export type StoredSheet = { role: "overview" | "slow"; bytes: Uint8Array };
export type SheetCheck = { ok: boolean; issues: string[]; sheets: { index: number; role: StoredSheet["role"]; w: number; h: number; cellSeenH: number }[]; quality: number };

export const SHEET_RULES = { minShortSide: 600, minAspect: 0.5, maxAspect: 2, minCellSeenH: 240, fullQualityCellH: 512, cols: 4, rows: 3 } as const;

export function validateSheets(stored: StoredSheet[]): SheetCheck {
  const issues: string[] = [];
  const sheets: SheetCheck["sheets"] = [];
  stored.forEach((s, i) => {
    const size = jpegSize(s.bytes);
    if (!size) return void issues.push(`hoja ${i + 1}: no es un JPEG legible`);
    const aspect = size.w / size.h;
    if (Math.min(size.w, size.h) < SHEET_RULES.minShortSide) return void issues.push(`hoja ${i + 1}: ${size.w}×${size.h} demasiado pequeña`);
    if (aspect < SHEET_RULES.minAspect || aspect > SHEET_RULES.maxAspect) return void issues.push(`hoja ${i + 1}: proporción ${aspect.toFixed(2)} fuera de rango`);
    const cell = sheetCellSeen(size.w / SHEET_RULES.cols, size.h / SHEET_RULES.rows, SHEET_RULES.cols, SHEET_RULES.rows);
    if (cell.h < SHEET_RULES.minCellSeenH) return void issues.push(`hoja ${i + 1}: cada fotograma se ve a ${cell.h} px de alto (< ${SHEET_RULES.minCellSeenH})`);
    sheets.push({ index: i, role: s.role, w: size.w, h: size.h, cellSeenH: cell.h });
  });
  if (!sheets.some((s) => s.role === "overview")) issues.push("falta la vista general válida");
  if (!sheets.some((s) => s.role === "slow")) issues.push("falta una hoja válida a cámara lenta del golpe");
  const minCell = sheets.length ? Math.min(...sheets.map((s) => s.cellSeenH)) : 0;
  const quality = Math.round(Math.min(1, Math.max(0.6, minCell / SHEET_RULES.fullQualityCellH)) * 100) / 100;
  return { ok: issues.length === 0, issues, sheets, quality };
}

/** Plan de imágenes solo con hojas guardadas: sin recortes (no se inventan), con su Q. */
export function planFromSheets(check: SheetCheck): ImagePlan {
  const overviewTokens = check.sheets.reduce((a, s) => a + imageTokens(s.w, s.h), 0);
  return { images: [], overviewTokens, cropTokens: 0, zoomTokens: 0, totalTokens: overviewTokens, missing: ["recortes del jugador y ampliaciones del impacto: necesitan el vídeo original a resolución completa"], quality: check.quality };
}

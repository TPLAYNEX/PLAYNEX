/**
 * Instrucciones permanentes de la IA (generales y de Vision).
 *  - Límite: 60.000 caracteres (contados como letras reales, igual que Postgres char_length).
 *  - Nunca se recortan: si se pasan del límite, se avisa y NO se guarda.
 *  - Integridad: huella SHA-256 del texto guardado y del enviado a OpenAI.
 */
export const INSTRUCTIONS_MAX = 60_000;

/** Saltos de línea normalizados (el navegador envía \r\n en los formularios). */
export const normalizeInstructions = (text: string) => text.replace(/\r\n?/g, "\n");

/** Caracteres reales (puntos de código: un emoji cuenta 1, como en la base de datos). */
export const countChars = (text: string) => Array.from(text).length;

export function checkInstructions(text: string): { chars: number; max: number; available: number; ok: boolean } {
  const chars = countChars(text);
  return { chars, max: INSTRUCTIONS_MAX, available: INSTRUCTIONS_MAX - chars, ok: chars <= INSTRUCTIONS_MAX };
}

/** Huella SHA-256 (hex) del texto, con Web Crypto (navegador, Node y Cloudflare). */
export async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Datos de versión que se guardan junto a cada texto de instrucciones. */
export type InstructionsMeta = { version: number; chars: number; sha256: string; saved_at: string };

/** Nueva versión: sube solo si el texto ha cambiado. */
export function nextMeta(prev: Partial<InstructionsMeta> | null | undefined, chars: number, sha256: string, now: Date): InstructionsMeta {
  const v = Number(prev?.version ?? 0) || 0;
  if (prev?.sha256 === sha256) return { version: v || 1, chars, sha256, saved_at: prev.saved_at ?? now.toISOString() };
  return { version: v + 1, chars, sha256, saved_at: now.toISOString() };
}

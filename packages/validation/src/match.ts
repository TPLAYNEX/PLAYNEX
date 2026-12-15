import { matchWinner, type SetScore } from "@playnex/core";
import { z } from "zod";

/** Niveles que se ofrecen al abrir un partido: 0 a 7 en pasos de 0,25. */
export const LEVEL_STEPS = Array.from({ length: 29 }, (_, i) => i / 4);

const level = z.coerce.number().min(0).max(7).multipleOf(0.25);

/** Rango de nivel y opciones comunes de un partido (con o sin pista). */
export const matchOptionsSchema = z
  .object({
    levelMin: level,
    levelMax: level,
    competitive: z.preprocess((v) => v === "on" || v === true, z.boolean()),
    note: z
      .string()
      .trim()
      .max(280)
      .transform((v) => (v === "" ? undefined : v))
      .optional(),
  })
  .refine((v) => v.levelMin <= v.levelMax, { path: ["levelMax"], message: "range" });

/** Partido fuera de un club de PuntoLab: lugar, día, hora y duración. */
export const externalMatchSchema = z.object({
  locationName: z.string().trim().min(2).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  minutes: z.coerce.number().int().min(30).max(300),
});

/**
 * Marcador enviado como s1a, s1b, s2a, s2b, s3a, s3b (a = equipo 1, b = equipo 2).
 * Los sets vacíos al final se ignoran. Devuelve null si no es un resultado válido.
 */
export function parseSetsForm(form: Record<string, string>): SetScore[] | null {
  const sets: SetScore[] = [];
  for (let i = 1; i <= 3; i++) {
    const a = (form[`s${i}a`] ?? "").trim();
    const b = (form[`s${i}b`] ?? "").trim();
    if (a === "" && b === "") continue;
    if (!/^\d$/.test(a) || !/^\d$/.test(b)) return null;
    sets.push([Number(a), Number(b)]);
  }
  return matchWinner(sets) ? sets : null;
}

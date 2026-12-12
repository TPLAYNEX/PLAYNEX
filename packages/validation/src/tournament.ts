import { parseMoneyToCents } from "@playnex/core";
import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const level = z.coerce.number().min(0).max(7).multipleOf(0.25);

/** Datos básicos de un torneo. */
export const tournamentSchema = z
  .object({
    /** Torneo o liga. */
    kind: z.enum(["tournament", "league"]).default("tournament"),
    name: z.string().trim().min(3).max(120),
    startsOn: date,
    endsOn: date,
    registrationClosesOn: date.optional().or(z.literal("").transform(() => undefined)),
    description: z
      .string()
      .trim()
      .max(2000)
      .transform((v) => (v === "" ? undefined : v))
      .optional(),
  })
  .refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "order" })
  .refine((v) => !v.registrationClosesOn || v.registrationClosesOn <= v.endsOn, {
    path: ["registrationClosesOn"],
    message: "order",
  });

/**
 * Categoría: nivel, precio de inscripción POR JUGADOR (y de la segunda inscripción) y plazas.
 * El formato se elige después, cuando ya están inscritas las parejas. Máximo y mínimo, opcionales.
 */
export const categorySchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    levelMin: level,
    levelMax: level,
    maxTeams: z
      .string()
      .trim()
      .transform((v) => (v === "" ? undefined : Number(v)))
      .pipe(z.number().int().min(2).max(128).optional()),
    minTeams: z
      .string()
      .trim()
      .transform((v) => (v === "" ? undefined : Number(v)))
      .pipe(z.number().int().min(2).max(128).optional()),
    entryFee: z
      .string()
      .trim()
      .transform((v, ctx) => {
        if (v === "") return 0;
        const cents = parseMoneyToCents(v);
        if (cents === null) {
          ctx.addIssue({ code: "custom", message: "money" });
          return z.NEVER;
        }
        return cents;
      }),
    secondEntryFee: z
      .string()
      .trim()
      .transform((v, ctx) => {
        if (v === "") return undefined;
        const cents = parseMoneyToCents(v);
        if (cents === null) {
          ctx.addIssue({ code: "custom", message: "money" });
          return z.NEVER;
        }
        return cents;
      }),
  })
  .refine((v) => v.levelMin <= v.levelMax, { path: ["levelMax"], message: "range" })
  .refine((v) => v.minTeams === undefined || v.maxTeams === undefined || v.minTeams <= v.maxTeams, { path: ["minTeams"], message: "range" });

/** Cuadro: el organizador elige el formato; en grupos, cuántas parejas por grupo y cuántas pasan. */
export const drawSchema = z
  .object({
    format: z.enum(["groups_knockout", "knockout", "league"]),
    groupSize: z.coerce.number().int().min(2).max(16).optional(),
    qualifiers: z.coerce.number().int().min(1).max(15).optional(),
  })
  .refine((v) => v.format !== "groups_knockout" || (v.groupSize !== undefined && v.qualifiers !== undefined && v.qualifiers < v.groupSize), {
    path: ["qualifiers"],
    message: "range",
  });

/** Inscripción: el nombre de usuario de la pareja (también se admite su email). */
export const registerTeamSchema = z.object({
  partner: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().replace(/^@/, "").toLowerCase() : v),
    z.union([z.string().regex(/^[a-z0-9_.]{3,20}$/), z.string().email()]),
  ),
});

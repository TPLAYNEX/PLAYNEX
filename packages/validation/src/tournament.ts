import { parseMoneyToCents } from "@playnex/core";
import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const level = z.coerce.number().min(0).max(7).multipleOf(0.25);

/** Datos básicos de un torneo. */
export const tournamentSchema = z
  .object({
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

/** Categoría: nivel, plazas, precio de inscripción y formato. */
export const categorySchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    levelMin: level,
    levelMax: level,
    maxTeams: z.coerce.number().int().min(2).max(128),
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
    format: z.enum(["groups_knockout", "knockout", "league"]),
    groupSize: z.coerce.number().int().min(3).max(6).default(4),
    qualifiers: z.coerce.number().int().min(1).max(4).default(2),
  })
  .refine((v) => v.levelMin <= v.levelMax, { path: ["levelMax"], message: "range" });

/** Inscripción: el email de la pareja. */
export const registerTeamSchema = z.object({
  partnerEmail: z.string().trim().toLowerCase().email(),
});

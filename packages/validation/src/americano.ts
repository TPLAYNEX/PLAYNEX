import { z } from "zod";

export const AMERICANO_SIZES = [4, 8, 12, 16, 20, 24] as const;

/** Nuevo americano. */
export const americanoSchema = z.object({
  name: z.string().trim().min(3).max(120),
  locationName: z.string().trim().min(2).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  maxPlayers: z.coerce.number().int().refine((n) => (AMERICANO_SIZES as readonly number[]).includes(n)),
  pointsPerMatch: z.coerce.number().int().min(8).max(64),
  rounds: z
    .string()
    .trim()
    .transform((v) => (v === "" ? undefined : Number(v)))
    .pipe(z.number().int().min(1).max(31).optional()),
});

export const guestSchema = z.object({ guestName: z.string().trim().min(2).max(60) });

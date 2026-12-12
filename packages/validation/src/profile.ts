import { z } from "zod";
import { usernameSchema } from "./username";

export const profileUpdateSchema = z.object({
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(120).optional(),
  displayName: z.string().trim().min(2).max(40).optional(),
  username: usernameSchema.optional(),
  countryCode: z.string().regex(/^[A-Z]{2}$/).optional(),
  locale: z.enum(["es", "en"]).optional(),
  birthDate: z.iso.date().optional(),
  dominantHand: z.enum(["right", "left"]).optional(),
  preferredSide: z.enum(["right", "left", "both"]).optional(),
  /** Zona del jugador para el ranking local, provincial y autonómico. */
  city: z.string().trim().min(2).max(80).optional(),
  province: z.string().trim().min(2).max(80).optional(),
  region: z.string().trim().min(2).max(80).optional(),
});

export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

/** En España, por debajo de 14 años hace falta el consentimiento de un tutor (LOPDGDD). */
export const GUARDIAN_CONSENT_AGE = 14;

export function needsGuardianConsent(birthDate: Date, today: Date = new Date()): boolean {
  let age = today.getUTCFullYear() - birthDate.getUTCFullYear();
  const beforeBirthday =
    today.getUTCMonth() < birthDate.getUTCMonth() ||
    (today.getUTCMonth() === birthDate.getUTCMonth() && today.getUTCDate() < birthDate.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age < GUARDIAN_CONSENT_AGE;
}

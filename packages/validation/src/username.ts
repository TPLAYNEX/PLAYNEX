import { z } from "zod";

/** Nombre de usuario (vacío = sin indicar): 3–20 letras minúsculas, números, punto o guion bajo («@» delante se ignora). */
export const usernameSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().replace(/^@/, "").toLowerCase() || undefined : v),
  z.string().regex(/^[a-z0-9_.]{3,20}$/).optional(),
);

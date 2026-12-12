import { z } from "zod";
import { needsGuardianConsent } from "./profile";
import { usernameSchema } from "./username";

/** Una casilla de formulario HTML llega como "on" o no llega. */
export const checkbox = z.preprocess((v) => v === "on" || v === true || v === "true", z.boolean());

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const passwordSchema = z
  .string()
  .min(8)
  .max(72)
  .regex(/[A-Za-z]/)
  .regex(/[0-9]/);

export const signupSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(120),
    email: emailSchema,
    password: passwordSchema,
    /** Nombre de usuario (opcional: si se deja vacío, se genera uno). */
    username: usernameSchema.optional(),
    birthDate: z.iso.date(),
    acceptTerms: checkbox.refine((v) => v === true),
    acceptPrivacy: checkbox.refine((v) => v === true),
    marketing: checkbox,
    guardianConsent: checkbox,
  })
  .superRefine((data, ctx) => {
    const birth = new Date(`${data.birthDate}T00:00:00Z`);
    if (Number.isNaN(birth.getTime()) || birth > new Date() || birth.getUTCFullYear() < 1900) {
      ctx.addIssue({ code: "custom", path: ["birthDate"], message: "invalid" });
      return;
    }
    if (needsGuardianConsent(birth) && !data.guardianConsent) {
      ctx.addIssue({ code: "custom", path: ["guardianConsent"], message: "required" });
    }
  });

export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(72),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { path: ["confirm"], message: "mismatch" });

/** Nombre público por defecto: "Carla R." */
export function defaultDisplayName(firstName: string, lastName: string): string {
  const name = `${firstName.trim()} ${lastName.trim().charAt(0).toUpperCase()}.`.trim();
  return name.slice(0, 40);
}

/** Solo permite redirigir a rutas internas (evita redirecciones a webs externas). */
export function safeNextPath(next: unknown, fallback: string): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  return next;
}

/** Lista de campos con error, para mostrar mensajes traducidos en la interfaz. */
export function fieldsWithErrors(error: z.ZodError): string[] {
  return [...new Set(error.issues.map((issue) => String(issue.path[0] ?? "form")))];
}

import { COUNTRY_CODES, ORGANIZATION_TYPES } from "@playnex/core";
import { z } from "zod";

/** Mismas reglas que las restricciones CHECK de la tabla organizations. */
/** Direcciones reservadas por rutas de la propia web. */
export const RESERVED_SLUGS = ["new", "admin", "account", "login", "signup", "api", "auth", "legal", "club", "clubs"];

export const slugSchema = z
  .string()
  .min(3)
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Solo minúsculas, números y guiones")
  .refine((s) => !RESERVED_SLUGS.includes(s), "Dirección reservada");

export const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/, "Código de país ISO de 2 letras");
export const currencySchema = z.string().regex(/^[A-Z]{3}$/, "Código de moneda ISO de 3 letras");

export const timeZoneSchema = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Zona horaria no válida");

export const organizationCreateSchema = z.object({
  type: z.enum(ORGANIZATION_TYPES).default("club"),
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  countryCode: countryCodeSchema,
  timeZone: timeZoneSchema,
  currency: currencySchema,
  locale: z.string().default("es"),
  email: z.email().optional(),
  phone: z.string().max(30).optional(),
  website: z.url().optional(),
});

export type OrganizationCreateInput = z.infer<typeof organizationCreateSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? undefined : v))
    .optional();

/** Formulario de alta de club: moneda y zona horaria salen del país. */
export const clubSignupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  /** Dirección web dentro de PuntoLab: opcional (si no se pone, sale del nombre). */
  slug: z
    .string()
    .trim()
    .transform((v) => (v === "" ? undefined : v))
    .pipe(slugSchema.optional())
    .optional(),
  countryCode: z.enum(COUNTRY_CODES),
  /** Ubicación del club: obligatoria. */
  addressLine: z.string().trim().min(3).max(200),
  postalCode: optionalText(20),
  city: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  /** Teléfono: obligatorio. */
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,30}$/),
  legalName: optionalText(160),
  taxId: optionalText(30),
});

export type ClubSignupInput = z.infer<typeof clubSignupSchema>;

/** Convierte un nombre en un slug válido: "Club Pádel Guadix" → "club-padel-guadix". */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

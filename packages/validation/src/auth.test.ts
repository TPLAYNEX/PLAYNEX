import { describe, expect, it } from "vitest";
import { defaultDisplayName, fieldsWithErrors, safeNextPath, signupSchema } from "./auth";
import { clubSignupSchema } from "./organization";

const adult = {
  firstName: "Carla",
  lastName: "Ruiz",
  email: "  Carla@Example.COM ",
  password: "padel2026",
  birthDate: "1995-04-12",
  acceptTerms: "on",
  acceptPrivacy: "on",
};

describe("registro", () => {
  it("acepta un adulto con los consentimientos obligatorios", () => {
    const parsed = signupSchema.parse(adult);
    expect(parsed.email).toBe("carla@example.com");
    expect(parsed.marketing).toBe(false);
  });

  it("exige aceptar condiciones y privacidad", () => {
    const result = signupSchema.safeParse({ ...adult, acceptPrivacy: undefined });
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldsWithErrors(result.error)).toContain("acceptPrivacy");
  });

  it("exige contraseñas con letras y números", () => {
    expect(signupSchema.safeParse({ ...adult, password: "solosletras" }).success).toBe(false);
    expect(signupSchema.safeParse({ ...adult, password: "12345678" }).success).toBe(false);
    expect(signupSchema.safeParse({ ...adult, password: "a1" }).success).toBe(false);
  });

  it("pide el consentimiento del tutor a menores de 14", () => {
    const year = new Date().getUTCFullYear() - 10;
    const child = { ...adult, birthDate: `${year}-01-01` };
    const result = signupSchema.safeParse(child);
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldsWithErrors(result.error)).toEqual(["guardianConsent"]);
    expect(signupSchema.safeParse({ ...child, guardianConsent: "on" }).success).toBe(true);
  });

  it("rechaza fechas de nacimiento futuras", () => {
    const year = new Date().getUTCFullYear() + 1;
    expect(signupSchema.safeParse({ ...adult, birthDate: `${year}-01-01` }).success).toBe(false);
  });
});

describe("utilidades", () => {
  it("nombre público con inicial del apellido", () => {
    expect(defaultDisplayName("Carla", "ruiz")).toBe("Carla R.");
  });

  it("solo redirige a rutas internas", () => {
    expect(safeNextPath("/es/account", "/")).toBe("/es/account");
    expect(safeNextPath("https://malo.com", "/")).toBe("/");
    expect(safeNextPath("//malo.com", "/")).toBe("/");
    expect(safeNextPath(undefined, "/es")).toBe("/es");
  });
});

describe("alta de club", () => {
  const club = {
    name: "Club Pádel Guadix",
    slug: "club-padel-guadix",
    countryCode: "ES",
    city: "Guadix",
    email: "info@club.es",
    phone: "",
  };

  it("acepta un club válido y convierte vacíos en ausentes", () => {
    const parsed = clubSignupSchema.parse(club);
    expect(parsed.phone).toBeUndefined();
  });

  it("rechaza países no disponibles", () => {
    expect(clubSignupSchema.safeParse({ ...club, countryCode: "ZZ" }).success).toBe(false);
  });
});

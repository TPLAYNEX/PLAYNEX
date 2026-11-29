import { describe, expect, it } from "vitest";
import { organizationCreateSchema, slugify } from "./organization";
import { needsGuardianConsent } from "./profile";

describe("alta de organización", () => {
  const valid = {
    name: "Club Pádel Guadix",
    slug: "club-padel-guadix",
    countryCode: "ES",
    timeZone: "Europe/Madrid",
    currency: "EUR",
  };

  it("acepta un club válido y aplica valores por defecto", () => {
    const parsed = organizationCreateSchema.parse(valid);
    expect(parsed.type).toBe("club");
    expect(parsed.locale).toBe("es");
  });

  it("rechaza slugs con mayúsculas o espacios", () => {
    expect(organizationCreateSchema.safeParse({ ...valid, slug: "Club Padel" }).success).toBe(false);
  });

  it("rechaza zonas horarias inexistentes", () => {
    expect(organizationCreateSchema.safeParse({ ...valid, timeZone: "Marte/Olympus" }).success).toBe(false);
  });

  it("rechaza monedas mal escritas", () => {
    expect(organizationCreateSchema.safeParse({ ...valid, currency: "euro" }).success).toBe(false);
  });
});

describe("slugify", () => {
  it("quita tildes, espacios y símbolos", () => {
    expect(slugify("Club Pádel Guadix")).toBe("club-padel-guadix");
    expect(slugify("  ¡Pádel & Más!  ")).toBe("padel-mas");
  });
});

describe("consentimiento del tutor", () => {
  const today = new Date(Date.UTC(2026, 10, 29));

  it("lo pide para menores de 14 años", () => {
    expect(needsGuardianConsent(new Date(Date.UTC(2013, 0, 1)), today)).toBe(true);
  });

  it("no lo pide con 14 años cumplidos", () => {
    expect(needsGuardianConsent(new Date(Date.UTC(2012, 10, 29)), today)).toBe(false);
  });

  it("lo pide si cumple 14 mañana", () => {
    expect(needsGuardianConsent(new Date(Date.UTC(2012, 10, 30)), today)).toBe(true);
  });
});

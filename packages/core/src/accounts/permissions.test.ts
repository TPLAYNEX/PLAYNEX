import { describe, expect, it } from "vitest";
import { can, canPlatform, ORGANIZATION_PERMISSIONS, ROLE_PERMISSIONS } from "./permissions";
import { isMemberRole, MEMBER_ROLES } from "./roles";

describe("permisos de organización", () => {
  it("el owner puede hacerlo todo", () => {
    for (const permission of ORGANIZATION_PERMISSIONS) {
      expect(can("owner", permission)).toBe(true);
    }
  });

  it("solo el owner gestiona cobros y equipo", () => {
    for (const role of MEMBER_ROLES.filter((r) => r !== "owner")) {
      expect(can(role, "organization.billing")).toBe(false);
      expect(can(role, "members.manage")).toBe(false);
    }
  });

  it("el personal de recepción reserva pero no reembolsa ni cambia precios", () => {
    expect(can("staff", "bookings.create")).toBe(true);
    expect(can("staff", "bookings.refund")).toBe(false);
    expect(can("staff", "pricing.manage")).toBe(false);
  });

  it("el árbitro solo introduce resultados", () => {
    expect(can("referee", "results.enter")).toBe(true);
    expect(can("referee", "bookings.create")).toBe(false);
  });

  it("sin rol no hay permisos", () => {
    expect(can(null, "organization.view")).toBe(false);
    expect(can(undefined, "bookings.view")).toBe(false);
  });

  it("todos los roles tienen una lista de permisos", () => {
    for (const role of MEMBER_ROLES) {
      expect(ROLE_PERMISSIONS[role].length).toBeGreaterThan(0);
    }
  });
});

describe("permisos de plataforma", () => {
  it("solo super_admin gestiona administradores", () => {
    expect(canPlatform("super_admin", "platform.roles.manage")).toBe(true);
    expect(canPlatform("support", "platform.roles.manage")).toBe(false);
    expect(canPlatform("finance", "platform.roles.manage")).toBe(false);
  });

  it("finanzas no puede suspender usuarios", () => {
    expect(canPlatform("finance", "platform.users.suspend")).toBe(false);
  });
});

describe("validación de roles", () => {
  it("reconoce roles válidos y rechaza el resto", () => {
    expect(isMemberRole("manager")).toBe(true);
    expect(isMemberRole("admin")).toBe(false);
    expect(isMemberRole(42)).toBe(false);
  });
});

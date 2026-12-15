import type { MemberRole, PlatformRole } from "./roles";

/**
 * Permisos finos dentro de una organización. La base de datos (RLS) es la
 * barrera principal; esta tabla decide qué ve y qué puede intentar cada rol
 * en la interfaz y en el servidor. Añadir un permiso aquí no da acceso a
 * datos que la base de datos no permita.
 */
export const ORGANIZATION_PERMISSIONS = [
  "organization.view",
  "organization.edit",
  "organization.billing",
  "members.view",
  "members.manage",
  "courts.manage",
  "schedules.manage",
  "pricing.manage",
  "bookings.view",
  "bookings.create",
  "bookings.cancel",
  "bookings.refund",
  "customers.view",
  "customers.manage",
  "reports.view",
  "competitions.manage",
  "results.enter",
] as const;

export type OrganizationPermission = (typeof ORGANIZATION_PERMISSIONS)[number];

const ALL: readonly OrganizationPermission[] = ORGANIZATION_PERMISSIONS;

export const ROLE_PERMISSIONS: Record<MemberRole, readonly OrganizationPermission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => p !== "organization.billing" && p !== "members.manage"),
  staff: [
    "organization.view",
    "members.view",
    "bookings.view",
    "bookings.create",
    "bookings.cancel",
    "customers.view",
    "customers.manage",
  ],
  coach: ["organization.view", "bookings.view", "bookings.create", "customers.view"],
  referee: ["organization.view", "results.enter"],
};

export function can(role: MemberRole | null | undefined, permission: OrganizationPermission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Acciones reservadas a la administración de PuntoLab. */
export const PLATFORM_PERMISSIONS = [
  "platform.organizations.verify",
  "platform.organizations.suspend",
  "platform.users.view",
  "platform.users.suspend",
  "platform.roles.manage",
  "platform.finance.view",
  "platform.settings.manage",
  "platform.audit.view",
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRole, readonly PlatformPermission[]> = {
  super_admin: PLATFORM_PERMISSIONS,
  support: [
    "platform.organizations.verify",
    "platform.users.view",
    "platform.audit.view",
  ],
  finance: ["platform.finance.view", "platform.audit.view"],
};

export function canPlatform(
  role: PlatformRole | null | undefined,
  permission: PlatformPermission,
): boolean {
  if (!role) return false;
  return PLATFORM_ROLE_PERMISSIONS[role].includes(permission);
}

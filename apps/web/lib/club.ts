import "server-only";
import type { MemberRole, OrganizationStatus } from "@playnex/core";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPlatformRole, getUser, requireUser } from "@/lib/auth";

export type ClubOrg = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  country_code: string;
  time_zone: string;
  currency: string;
  email: string | null;
  phone: string | null;
};

const ORG_FIELDS = "id, name, slug, status, country_code, time_zone, currency, email, phone";

/**
 * Contexto del panel de un club: exige sesión y pertenecer al club (o ser de
 * la plataforma). Si no, 404: no revelamos qué clubes existen.
 */
export const getClubContext = cache(async (locale: string, slug: string, path = "") => {
  const { supabase, user } = await requireUser(locale, `/club/${slug}${path}`);
  const { data: org } = await supabase.from("organizations").select(ORG_FIELDS).eq("slug", slug).maybeSingle();
  if (!org) notFound();

  const [{ data: membership }, platformRole] = await Promise.all([
    supabase.from("organization_members").select("role").eq("organization_id", org.id).eq("user_id", user.id).maybeSingle(),
    getPlatformRole(supabase, user.id),
  ]);
  const role = (membership?.role as MemberRole | undefined) ?? null;
  if (!role && !platformRole) notFound();

  const canManage = role === "owner" || role === "manager" || platformRole !== null;
  const isOwner = role === "owner" || platformRole !== null;
  return { supabase, user, org: org as ClubOrg, role, platformRole, canManage, isOwner };
});

/** Para acciones de servidor: devuelve el contexto o null si no puede gestionar. */
export async function getManageableClub(organizationId: string) {
  const { supabase, user } = await getUser();
  if (!user) return null;
  const { data: org } = await supabase.from("organizations").select(ORG_FIELDS).eq("id", organizationId).maybeSingle();
  if (!org) return null;
  return { supabase, user, org: org as ClubOrg };
}

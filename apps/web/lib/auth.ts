import "server-only";
import type { PlatformRole } from "@playnex/core";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

/** Usuario con sesión iniciada, o null. Siempre verificado contra Supabase. */
export async function getUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user };
}

/** Exige sesión: si no la hay, lleva al login y vuelve después a `path`. */
export async function requireUser(locale: string, path: string) {
  const { supabase, user } = await getUser();
  if (!user) {
    redirect({ href: { pathname: "/login", query: { next: `/${locale}${path}` } }, locale });
  }
  return { supabase, user: user! };
}

export async function getPlatformRole(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<PlatformRole | null> {
  const { data } = await supabase
    .from("platform_roles")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  return (data?.role as PlatformRole | undefined) ?? null;
}

/** Origen público de la web, para los enlaces de los emails. */
export function siteUrl(headerOrigin: string | null): string {
  return process.env.NEXT_PUBLIC_SITE_URL || headerOrigin || "http://localhost:3000";
}

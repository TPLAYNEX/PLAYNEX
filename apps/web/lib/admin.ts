import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPlatformRole, requireUser } from "@/lib/auth";

/** Exige sesión y rol de plataforma; si no, 404 (no revelamos que existe el panel). */
export const requireAdmin = cache(async (locale: string, path = "/admin") => {
  const { supabase, user } = await requireUser(locale, path);
  const role = await getPlatformRole(supabase, user.id);
  if (!role) notFound();
  return { supabase, user, role };
});

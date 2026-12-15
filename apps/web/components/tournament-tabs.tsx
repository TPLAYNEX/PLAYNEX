import { getTranslations } from "next-intl/server";
import { cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

/** Pestañas «Torneo» y «Gestión» (esta solo para el organizador). */
export async function TournamentTabs({ id, clubSlug, active, kind }: { id: string; clubSlug: string; active: "info" | "manage"; kind: "tournament" | "league" }) {
  const t = await getTranslations("Tournaments.tabs");
  const tab = (on: boolean) => cn("rounded-t-xl px-4 py-2 text-sm font-bold", on ? "bg-surface text-petrol shadow-sm" : "text-muted hover:text-ink");
  return (
    <nav className="mt-4 flex gap-1 border-b border-ink/10" data-testid="tournament-tabs">
      <Link href={`/tournaments/${id}`} className={tab(active === "info")}>
        {kind === "league" ? t("league") : t("tournament")}
      </Link>
      <Link href={`/club/${clubSlug}/tournaments/${id}`} className={tab(active === "manage")}>
        {t("manage")}
      </Link>
    </nav>
  );
}

/** ¿Organiza este usuario la competición? (propietario o gestor del club, o equipo PuntoLab) */
export async function canOrganize(supabase: DB, userId: string | null, organizationId: string): Promise<boolean> {
  if (!userId) return false;
  const [{ data: m }, { data: r }] = await Promise.all([
    supabase.from("organization_members").select("user_id").eq("user_id", userId).eq("organization_id", organizationId).in("role", ["owner", "manager"]).limit(1),
    supabase.from("platform_roles").select("user_id").eq("user_id", userId).limit(1),
  ]);
  return Boolean(m?.length || r?.length);
}

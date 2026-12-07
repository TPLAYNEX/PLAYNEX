import { todayIn } from "@playnex/core";
import { getLocale, getTranslations } from "next-intl/server";
import { CreateTournamentForm } from "@/components/tournament-forms";
import { Badge, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getClubContext } from "@/lib/club";

type Row = { id: string; name: string; starts_on: string; ends_on: string; status: string };

export default async function ClubTournamentsPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const { supabase, org, canManage } = await getClubContext(locale, slug, "/tournaments");
  const t = await getTranslations("Tournaments");
  const loc = await getLocale();
  const df = new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  const { data } = await supabase
    .from("tournaments")
    .select("id, name, starts_on, ends_on, status")
    .eq("organization_id", org.id)
    .order("starts_on", { ascending: false });
  const rows = (data ?? []) as Row[];

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="text-lg font-bold">{t("clubTitle")}</h2>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-muted">{t("noneClub")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-ink/10">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <Link href={`/club/${slug}/tournaments/${r.id}`} className="font-semibold hover:underline">
                    {r.name}
                  </Link>
                  <p className="text-sm text-muted">
                    {df.format(new Date(`${r.starts_on}T00:00:00Z`))} – {df.format(new Date(`${r.ends_on}T00:00:00Z`))}
                  </p>
                </div>
                <Badge tone={r.status === "published" || r.status === "in_progress" ? "success" : "neutral"}>{t(`status.${r.status}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {canManage ? (
        <Card>
          <h2 className="text-lg font-bold">{t("newTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("newHelp")}</p>
          <div className="mt-4">
            <CreateTournamentForm organizationId={org.id} minDate={todayIn(org.time_zone)} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

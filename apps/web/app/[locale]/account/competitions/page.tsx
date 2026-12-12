import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge, Card, PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";

type Row = { id: string; name: string; kind: "tournament" | "league"; status: string; starts_on: string; ends_on: string; organizations: { name: string; slug: string } | null };

/** Mis competiciones: las que organizo y en las que estoy inscrito. */
export default async function MyCompetitions({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/account/competitions");
  const t = await getTranslations("MyCompetitions");
  const tt = await getTranslations("Tournaments");
  const df = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  // Organizo: competiciones de los clubes donde soy propietario o gestor
  const { data: mem } = await supabase.from("organization_members").select("organization_id").eq("user_id", user.id).in("role", ["owner", "manager"]);
  const orgIds = (mem ?? []).map((m) => m.organization_id as string);
  const { data: organized } = orgIds.length
    ? await supabase
        .from("tournaments")
        .select("id, name, kind, status, starts_on, ends_on, organizations(name, slug)")
        .in("organization_id", orgIds)
        .order("starts_on", { ascending: false })
        .limit(100)
    : { data: [] };

  // Inscrito: mis parejas
  const { data: teams } = await supabase
    .from("tournament_teams")
    .select("tournament_id, tournament_categories(name), tournaments(id, name, kind, status, starts_on, ends_on, organizations(name, slug))")
    .or(`player1_id.eq.${user.id},player2_id.eq.${user.id}`)
    .eq("status", "registered")
    .limit(100);
  const entered = ((teams ?? []) as unknown as { tournament_categories: { name: string } | null; tournaments: Row | null }[]).filter((x) => x.tournaments);

  const item = (r: Row, extra?: string, manage = false) => (
    <li key={`${r.id}-${extra ?? ""}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
      <span>
        <Link href={`/tournaments/${r.id}`} className="font-semibold hover:underline">
          {r.name}
        </Link>
        <span className="block text-xs text-muted">
          {r.kind === "league" ? t("league") : t("tournament")} · {r.organizations?.name} · {df.format(new Date(`${r.starts_on}T00:00:00Z`))}
          {extra ? ` · ${extra}` : ""}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <Badge tone={r.status === "published" || r.status === "in_progress" ? "success" : "neutral"}>{tt(`status.${r.status}` as "status.draft")}</Badge>
        {manage && r.organizations ? (
          <Link href={`/club/${r.organizations.slug}/tournaments/${r.id}`} className="text-xs font-bold text-petrol hover:underline">
            {t("manage")}
          </Link>
        ) : null}
      </span>
    </li>
  );

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")} wide>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card data-testid="my-organized">
          <h2 className="text-lg font-bold">{t("organized")}</h2>
          {organized?.length ? (
            <ul className="divide-y divide-ink/10 text-sm">{(organized as unknown as Row[]).map((r) => item(r, undefined, true))}</ul>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("noneOrganized")}</p>
          )}
        </Card>
        <Card data-testid="my-entered">
          <h2 className="text-lg font-bold">{t("entered")}</h2>
          {entered.length ? (
            <ul className="divide-y divide-ink/10 text-sm">{entered.map((e) => item(e.tournaments!, e.tournament_categories?.name))}</ul>
          ) : (
            <p className="mt-2 text-sm text-muted">
              {t("noneEntered")}{" "}
              <Link href="/competitions" className="font-bold text-petrol hover:underline">
                {t("findOne")}
              </Link>
            </p>
          )}
        </Card>
      </div>
    </PageShell>
  );
}

import { formatMoney } from "@playnex/core";
import { getTranslations } from "next-intl/server";
import { Alert, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getClubContext } from "@/lib/club";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ created?: string }>;
};

export default async function ClubSummaryPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  const { created } = await searchParams;
  const { supabase, org } = await getClubContext(locale, slug);
  const t = await getTranslations("ClubPanel.summary");

  const [{ data: venues }, { count: hoursCount }, { count: courtsCount }, { count: pricesCount }] = await Promise.all([
    supabase.from("venues").select("id, address_line").eq("organization_id", org.id),
    supabase.from("venue_opening_hours").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("courts").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("price_rules").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
  ]);

  const steps = [
    { key: "venue", done: Boolean(venues?.some((v) => v.address_line)), href: `/club/${slug}/venue` },
    { key: "hours", done: (hoursCount ?? 0) > 0, href: `/club/${slug}/venue` },
    { key: "courts", done: (courtsCount ?? 0) > 0, href: `/club/${slug}/courts` },
    { key: "prices", done: (pricesCount ?? 0) > 0, href: `/club/${slug}/prices` },
  ] as const;
  const doneCount = steps.filter((s) => s.done).length;

  // Estadísticas de los últimos 30 días (solo el equipo del club puede verlas)
  const { data: statsData } = await supabase.rpc("get_club_stats", { p_org: org.id, p_days: 30 });
  const stats = statsData as {
    bookings: number;
    cancelled: number;
    from_app: number;
    hours: number;
    revenue_cents: number;
    players: number;
    occupancy: number | null;
    by_hour: Record<string, number>;
    upcoming: number;
    open_matches: number;
  } | null;
  const tStats = await getTranslations("ClubPanel.stats");
  const hours = stats ? Object.entries(stats.by_hour).map(([h, n]) => [Number(h), n] as const) : [];
  const maxHour = Math.max(1, ...hours.map(([, n]) => n));

  return (
    <div className="space-y-6">
      {created ? <Alert tone="success">{t("created")}</Alert> : null}
      {org.status === "pending" ? <Alert>{t("pending")}</Alert> : null}
      {org.status === "suspended" ? <Alert tone="error">{t("suspended")}</Alert> : null}

      {stats ? (
        <Card data-testid="club-stats">
          <h2 className="text-lg font-bold">{tStats("title")}</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ["bookings", String(stats.bookings)],
              ["revenue", formatMoney(stats.revenue_cents, org.currency, locale)],
              ["occupancy", stats.occupancy === null ? "—" : `${stats.occupancy.toLocaleString(locale)} %`],
              ["players", String(stats.players)],
              ["hours", stats.hours.toLocaleString(locale)],
              ["fromApp", String(stats.from_app)],
              ["cancelled", String(stats.cancelled)],
              ["upcoming", String(stats.upcoming)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-mist p-3">
                <dt className="text-xs font-semibold text-muted">{tStats(k!)}</dt>
                <dd className="mt-1 text-2xl font-black text-petrol">{v}</dd>
              </div>
            ))}
          </dl>
          {hours.length > 0 ? (
            <div className="mt-6">
              <p className="text-sm font-semibold">{tStats("byHour")}</p>
              <div className="mt-2 flex h-24 items-end gap-1" role="img" aria-label={tStats("byHour")}>
                {Array.from({ length: 17 }, (_, i) => i + 7).map((h) => {
                  const n = hours.find(([x]) => x === h)?.[1] ?? 0;
                  return (
                    <div key={h} className="flex flex-1 flex-col items-center gap-1">
                      <div className="w-full rounded-t bg-petrol" style={{ height: `${(n / maxHour) * 72}px` }} title={`${h}:00 · ${n}`} />
                      <span className="text-[10px] text-muted">{h}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card>
        <h2 className="text-lg font-bold">{t("setupTitle", { done: doneCount, total: steps.length })}</h2>
        <ol className="mt-4 space-y-3">
          {steps.map((step, i) => (
            <li key={step.key} className="flex items-center justify-between gap-4 rounded-xl border border-ink/10 p-4">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${step.done ? "bg-brand text-brand-ink" : "bg-ink/5 text-muted"}`}
                >
                  {step.done ? "✓" : i + 1}
                </span>
                <div>
                  <p className="font-semibold">{t(`steps.${step.key}.title`)}</p>
                  <p className="text-sm text-muted">{t(`steps.${step.key}.text`)}</p>
                </div>
              </div>
              <Link href={step.href} className="shrink-0 text-sm font-semibold underline underline-offset-4">
                {step.done ? t("edit") : t("start")}
              </Link>
              <span className="sr-only">{step.done ? t("doneLabel") : t("todoLabel")}</span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

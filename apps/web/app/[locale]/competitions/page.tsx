import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge, buttonClass, Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@playnex/core";
import type { TournamentListItem } from "@/lib/tournaments";

const KINDS = ["tournament", "league"] as const;
const FILTERS = ["open", "upcoming", "all"] as const;

/** Competición: torneos y ligas, con filtros (inscripción abierta, próximas o todas). */
export default async function CompetitionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ kind?: string; filter?: string }>;
}) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  const kind = (KINDS as readonly string[]).includes(sp.kind ?? "") ? (sp.kind as (typeof KINDS)[number]) : "tournament";
  const filter = (FILTERS as readonly string[]).includes(sp.filter ?? "") ? (sp.filter as (typeof FILTERS)[number]) : "open";
  const t = await getTranslations("Competitions");
  const tt = await getTranslations("Tournaments");
  const tn = await getTranslations("Nav");
  const supabase = await createClient();
  const { data } = await supabase.rpc("list_tournaments", { p_kind: kind });
  const today = new Date().toISOString().slice(0, 10);
  const all = (data ?? []) as TournamentListItem[];
  const list = all.filter((x) => (filter === "open" ? x.registration_open : filter === "upcoming" ? x.starts_on >= today : true));
  const df = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const tab = (active: boolean) =>
    cn("rounded-full px-4 py-2 text-sm font-bold transition", active ? "bg-petrol text-brand-ink" : "bg-surface text-ink shadow-sm hover:bg-mist");

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
          <p className="mt-1 text-muted">{t("subtitle")}</p>
        </div>
        <Link href="/rankings" className={buttonClass.secondary} data-testid="competitions-ranking-link">
          {tn("rankings")}
        </Link>
      </div>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label={t("kindLabel")}>
        {KINDS.map((k) => (
          <Link key={k} href={{ pathname: "/competitions", query: { kind: k, filter } }} className={tab(k === kind)} data-testid={`kind-${k}`}>
            {t(`kinds.${k}`)}
          </Link>
        ))}
      </nav>
      <nav className="mt-3 flex flex-wrap gap-2 text-sm" aria-label={t("filterLabel")}>
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={{ pathname: "/competitions", query: { kind, filter: f } }}
            className={cn("rounded-full border px-3 py-1 font-semibold", f === filter ? "border-petrol text-petrol" : "border-ink/15 text-muted hover:text-ink")}
          >
            {t(`filters.${f}`)}
          </Link>
        ))}
      </nav>

      {list.length === 0 ? <p className="mt-8 text-muted">{t(`none_${kind}`)}</p> : null}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {list.map((x) => (
          <Card key={x.id} data-testid={`tournament-${x.id}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <Link href={`/tournaments/${x.id}`} className="text-lg font-bold hover:underline">
                  {x.name}
                </Link>
                <p className="text-sm text-muted">
                  {x.club_name}
                  {x.city ? ` · ${x.city}` : ""}
                </p>
              </div>
              <Badge tone={x.registration_open ? "success" : "neutral"}>
                {x.registration_open ? tt("registrationOpenBadge") : tt(`status.${x.status}`)}
              </Badge>
            </div>
            <p className="mt-3 text-sm font-semibold">
              {df.format(new Date(`${x.starts_on}T00:00:00Z`))}
              {x.ends_on !== x.starts_on ? ` – ${df.format(new Date(`${x.ends_on}T00:00:00Z`))}` : ""}
            </p>
            <p className="text-sm text-muted">
              {tt("summaryLine", { categories: x.categories, teams: x.teams })}
              {x.min_fee_cents && x.currency ? ` · ${t("fromFee", { fee: formatMoney(x.min_fee_cents, x.currency, locale) })}` : ""}
            </p>
            {x.registration_open ? (
              <Link href={`/tournaments/${x.id}`} className="mt-3 inline-block text-sm font-bold text-petrol hover:underline">
                {kind === "league" ? t("joinLeague") : t("joinTournament")} →
              </Link>
            ) : null}
          </Card>
        ))}
      </div>
    </main>
  );
}

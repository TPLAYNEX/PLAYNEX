import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

type Row = { position: number; user_id: string; name: string; value: number; count: number };
type Ranking = { has_place: boolean | null; me: { position: number; value: number; count: number; total: number } | null; rows: Row[] };

const SCOPES = ["local", "province", "region", "national"] as const;
const KINDS = ["points", "level"] as const;

/** Ranking por ámbito (local, provincial, autonómico, nacional) por puntos o por nivel. */
export default async function RankingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ kind?: string; scope?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const kind = (KINDS as readonly string[]).includes(sp.kind ?? "") ? (sp.kind as (typeof KINDS)[number]) : "points";
  const scope = (SCOPES as readonly string[]).includes(sp.scope ?? "") ? (sp.scope as (typeof SCOPES)[number]) : "national";
  const t = await getTranslations("Rankings");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data } = await supabase.rpc("get_area_ranking", { p_kind: kind, p_scope: scope, p_limit: 100 });
  const r = (data ?? { has_place: true, me: null, rows: [] }) as Ranking;
  const nf = new Intl.NumberFormat(locale, kind === "level" ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  const tab = (active: boolean) => cn("rounded-full px-4 py-2 text-sm font-bold", active ? "bg-petrol text-brand-ink" : "bg-surface text-ink hover:bg-mist");

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <Link href="/rankings/how" className="mt-1 inline-block font-semibold text-petrol underline" data-testid="ranking-how-link">
        {t("how")}
      </Link>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label={t("scopeLabel")}>
        {SCOPES.map((s) => (
          <Link key={s} href={{ pathname: "/rankings", query: { kind, scope: s } }} className={tab(s === scope)} aria-current={s === scope ? "page" : undefined}>
            {t(`scopes.${s}`)}
          </Link>
        ))}
      </nav>
      <nav className="mt-3 flex gap-2 text-sm" aria-label={t("title")}>
        {KINDS.map((k) => (
          <Link
            key={k}
            href={{ pathname: "/rankings", query: { kind: k, scope } }}
            className={cn("rounded-full border px-3 py-1 font-semibold", k === kind ? "border-petrol text-petrol" : "border-ink/15 text-muted hover:text-ink")}
          >
            {k === "points" ? t("byPoints") : t("byLevel")}
          </Link>
        ))}
      </nav>

      {user ? (
        <Card className="mt-6" data-testid="my-ranking">
          {r.has_place === false ? (
            <p className="text-sm">
              {t("noPlace")}{" "}
              <Link href="/account" className="font-bold text-petrol hover:underline">
                {t("completeProfile")}
              </Link>
            </p>
          ) : r.me ? (
            <p className="text-sm">
              {t("myPosition", { position: r.me.position, total: r.me.total })}{" "}
              <b>{nf.format(Number(r.me.value))}</b> {kind === "points" ? t("pointsUnit") : t("levelUnit")}
            </p>
          ) : (
            <p className="text-sm text-muted">{kind === "points" ? t("notRankedPoints") : t("notRankedLevel")}</p>
          )}
        </Card>
      ) : null}

      <Card className="mt-4 p-0">
        {r.rows.length === 0 ? (
          <p className="p-6 text-muted">{t("empty")}</p>
        ) : (
          <table className="w-full text-sm" data-testid="ranking-table">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-3">#</th>
                <th>{t("player")}</th>
                <th className="text-right">{kind === "level" ? t("level") : t("points")}</th>
                <th className="px-4 text-right">{kind === "level" ? t("matches") : t("events")}</th>
              </tr>
            </thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.user_id} className={cn("border-t border-ink/10", x.position <= 3 && "font-semibold", x.user_id === user?.id && "bg-brand/15")}>
                  <td className="px-4 py-2.5">
                    <span className={cn("inline-flex h-7 w-7 items-center justify-center rounded-full text-xs", x.position <= 3 ? "bg-brand text-brand-ink" : "bg-mist")}>
                      {x.position}
                    </span>
                  </td>
                  <td>
                    <Link href={`/players/${x.user_id}`} className="hover:underline">
                      {x.name}
                    </Link>
                  </td>
                  <td className="text-right font-black text-petrol">{nf.format(Number(x.value))}</td>
                  <td className="px-4 text-right text-muted">{x.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </main>
  );
}

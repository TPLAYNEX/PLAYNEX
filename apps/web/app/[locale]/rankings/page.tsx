import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

type Row = { position: number; user_id: string; name: string; value: number; count: number };

export default async function RankingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ kind?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { kind: k } = await searchParams;
  const kind = k === "points" ? "points" : "level";
  const t = await getTranslations("Rankings");
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_rankings", { p_kind: kind, p_limit: 100 });
  const rows = (data ?? []) as Row[];
  const nf = new Intl.NumberFormat(locale, kind === "level" ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  const tab = (active: boolean) =>
    cn("rounded-full px-4 py-2 text-sm font-bold", active ? "bg-petrol text-white" : "bg-white text-ink hover:bg-mist");

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <p className="mt-1 text-muted">{kind === "level" ? t("levelHelp") : t("pointsHelp")}</p>
      <nav className="mt-6 flex gap-2" aria-label={t("title")}>
        <Link href="/rankings" className={tab(kind === "level")} aria-current={kind === "level" ? "page" : undefined}>
          {t("byLevel")}
        </Link>
        <Link href={{ pathname: "/rankings", query: { kind: "points" } }} className={tab(kind === "points")} aria-current={kind === "points" ? "page" : undefined}>
          {t("byPoints")}
        </Link>
      </nav>
      <Card className="mt-6 p-0">
        {rows.length === 0 ? (
          <p className="p-6 text-muted">{t("empty")}</p>
        ) : (
          <table className="w-full text-sm" data-testid="ranking-table">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-3">#</th>
                <th>{t("player")}</th>
                <th className="text-right">{kind === "level" ? t("level") : t("points")}</th>
                <th className="px-4 text-right">{kind === "level" ? t("matches") : t("tournaments")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.user_id} className={cn("border-t border-ink/10", r.position <= 3 && "font-semibold")}>
                  <td className="px-4 py-2.5">
                    <span className={cn("inline-flex h-7 w-7 items-center justify-center rounded-full text-xs", r.position <= 3 ? "bg-brand text-brand-ink" : "bg-mist")}>
                      {r.position}
                    </span>
                  </td>
                  <td>
                    <Link href={`/players/${r.user_id}`} className="hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="text-right font-black text-petrol">{nf.format(Number(r.value))}</td>
                  <td className="px-4 text-right text-muted">{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </main>
  );
}

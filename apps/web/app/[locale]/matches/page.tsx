import { getTranslations, setRequestLocale } from "next-intl/server";
import { MatchCard } from "@/components/match-card";
import { buttonClass, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import type { MatchView } from "@/lib/matches";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string; level?: string }>;
};

export default async function MatchesPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { tab, level } = await searchParams;
  const { supabase, user } = await requireUser(locale, "/matches");
  const t = await getTranslations("Matches");
  const mine = tab === "mine";

  const { data: myLevel } = await supabase
    .from("player_sport_profiles")
    .select("level, sports!inner(code)")
    .eq("user_id", user.id)
    .eq("sports.code", "padel")
    .maybeSingle();
  const lvl = myLevel ? Number(myLevel.level) : null;

  let matches: MatchView[] = [];
  if (mine) {
    const { data } = await supabase.rpc("get_my_matches");
    matches = (data ?? []) as MatchView[];
  } else {
    const now = new Date();
    const { data } = await supabase.rpc("list_open_matches", {
      p_from: now.toISOString(),
      p_to: new Date(now.getTime() + 31 * 86400000).toISOString(),
    });
    matches = (data ?? []) as MatchView[];
    if (level === "mine" && lvl !== null) {
      matches = matches.filter((m) => lvl >= Number(m.level_min) && lvl <= Number(m.level_max));
    }
  }

  const tabClass = (active: boolean) =>
    cn("rounded-full px-4 py-2 text-sm font-bold", active ? "bg-petrol text-brand-ink" : "bg-surface text-ink hover:bg-mist");

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
          <p className="mt-1 text-muted">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/americanos" className={buttonClass.secondary}>
            {t("americanos")}
          </Link>
          <Link href="/clubs" className={buttonClass.secondary}>
            {t("bookAndOpen")}
          </Link>
          <Link href="/matches/new" className={buttonClass.brand}>
            {t("create")}
          </Link>
        </div>
      </div>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label={t("title")}>
        <Link href="/matches" className={tabClass(!mine && level !== "mine")} aria-current={!mine && level !== "mine" ? "page" : undefined}>
          {t("tabOpen")}
        </Link>
        {lvl !== null ? (
          <Link
            href={{ pathname: "/matches", query: { level: "mine" } }}
            className={tabClass(!mine && level === "mine")}
            aria-current={!mine && level === "mine" ? "page" : undefined}
          >
            {t("tabMyLevel")}
          </Link>
        ) : null}
        <Link href={{ pathname: "/matches", query: { tab: "mine" } }} className={tabClass(mine)} aria-current={mine ? "page" : undefined}>
          {t("tabMine")}
        </Link>
      </nav>

      {lvl === null ? (
        <p className="mt-6 rounded-xl bg-mist p-4 text-sm">
          {t("needLevel")}{" "}
          <Link href="/account/level" className="font-bold text-petrol underline">
            {t("setLevel")}
          </Link>
        </p>
      ) : null}

      {matches.length === 0 ? (
        <p className="mt-8 text-muted">{mine ? t("noneMine") : t("noneOpen")}</p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {matches.map((m) => (
            <MatchCard key={m.id} match={m} me={user.id} />
          ))}
        </div>
      )}
    </main>
  );
}

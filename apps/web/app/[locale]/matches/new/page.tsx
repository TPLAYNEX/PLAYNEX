import { defaultLevelRange, todayIn } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ExternalMatchForm } from "@/components/match-forms";
import { Card, PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";

export default async function NewMatchPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/matches/new");
  const t = await getTranslations("Matches");

  const [{ data: myLevel }, { data: profile }] = await Promise.all([
    supabase
      .from("player_sport_profiles")
      .select("level, sports!inner(code)")
      .eq("user_id", user.id)
      .eq("sports.code", "padel")
      .maybeSingle(),
    supabase.from("profiles").select("time_zone").eq("id", user.id).single(),
  ]);
  const timeZone = profile?.time_zone ?? "Europe/Madrid";
  const { data: orgs } = await supabase.from("organizations").select("name, venues(city)").eq("status", "active").order("name").limit(300);
  const clubs = ((orgs ?? []) as unknown as { name: string; venues: { city: string | null }[] }[]).map((o) =>
    o.venues[0]?.city ? `${o.name} (${o.venues[0].city})` : o.name,
  );
  const range = defaultLevelRange(Number(myLevel?.level ?? 3));

  return (
    <PageShell title={t("newTitle")} subtitle={t("newSubtitle")}>
      <div className="space-y-6">
        <Card className="bg-mist">
          <p className="text-sm">
            {t("atClubHint")}{" "}
            <Link href="/clubs" className="font-bold text-petrol underline">
              {t("findClub")}
            </Link>
          </p>
        </Card>
        {myLevel ? (
          <ExternalMatchForm clubs={clubs} defaultMin={range.min} defaultMax={range.max} timeZone={timeZone} minDate={todayIn(timeZone)} />
        ) : (
          <p className="rounded-xl bg-mist p-4 text-sm">
            {t("needLevel")}{" "}
            <Link href="/account/level" className="font-bold text-petrol underline">
              {t("setLevel")}
            </Link>
          </p>
        )}
      </div>
    </PageShell>
  );
}

import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import type { TournamentListItem } from "@/lib/tournaments";

export default async function TournamentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Tournaments");
  const supabase = await createClient();
  const { data } = await supabase.rpc("list_tournaments");
  const list = (data ?? []) as TournamentListItem[];
  const df = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <p className="mt-1 text-muted">{t("subtitle")}</p>
      {list.length === 0 ? <p className="mt-8 text-muted">{t("none")}</p> : null}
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
              <Badge tone={x.status === "published" ? "success" : "neutral"}>
                {x.status === "published" ? t("registrationOpenBadge") : t(`status.${x.status}`)}
              </Badge>
            </div>
            <p className="mt-3 text-sm font-semibold">
              {df.format(new Date(`${x.starts_on}T00:00:00Z`))}
              {x.ends_on !== x.starts_on ? ` – ${df.format(new Date(`${x.ends_on}T00:00:00Z`))}` : ""}
            </p>
            <p className="text-sm text-muted">{t("summaryLine", { categories: x.categories, teams: x.teams })}</p>
          </Card>
        ))}
      </div>
    </main>
  );
}

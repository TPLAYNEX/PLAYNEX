import { addDays, formatMoney, localToUtc, todayIn } from "@playnex/core";
import { getTranslations } from "next-intl/server";
import { cancelClubBooking } from "@/app/actions/booking";
import { Badge, buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getClubContext } from "@/lib/club";
import { AgendaForm } from "./agenda-form";

type Entry = {
  id: string;
  court_id: string;
  kind: "booking" | "block";
  status: "confirmed" | "cancelled";
  source: "app" | "club";
  starts_at: string;
  ends_at: string;
  price_cents: number | null;
  currency: string | null;
  who: string;
  note: string | null;
};

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ date?: string }>;
};

export default async function AgendaPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  const { date: qDate } = await searchParams;
  const { supabase, org, role, platformRole } = await getClubContext(locale, slug, "/agenda");
  const t = await getTranslations("Agenda");

  const tz = org.time_zone;
  const date = qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : todayIn(tz);
  const from = localToUtc(date, 0, tz) ?? new Date(`${date}T00:00:00Z`);
  const to = localToUtc(addDays(date, 1), 0, tz) ?? new Date(from.getTime() + 86400000);

  const [{ data: courtsData }, { data: agenda }] = await Promise.all([
    supabase.from("courts").select("id, name").eq("organization_id", org.id).eq("is_active", true).order("sort_order").order("name"),
    supabase.rpc("get_club_agenda", { p_org: org.id, p_from: from.toISOString(), p_to: to.toISOString() }),
  ]);
  const courts = (courtsData ?? []) as { id: string; name: string }[];
  const entries = (agenda ?? []) as Entry[];
  const canBook = platformRole !== null || role === "owner" || role === "manager" || role === "staff";
  const canBlock = canBook || role === "coach";

  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const dayTitle = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold capitalize">{dayTitle.format(new Date(`${date}T00:00:00Z`))}</h2>
        <div className="flex gap-2">
          <Link href={{ pathname: `/club/${slug}/agenda`, query: { date: addDays(date, -1) } }} className={buttonClass.secondary}>
            ← {t("prev")}
          </Link>
          <Link href={{ pathname: `/club/${slug}/agenda`, query: { date: todayIn(tz) } }} className={buttonClass.secondary}>
            {t("today")}
          </Link>
          <Link href={{ pathname: `/club/${slug}/agenda`, query: { date: addDays(date, 1) } }} className={buttonClass.secondary}>
            {t("next")} →
          </Link>
        </div>
      </div>

      {courts.length === 0 ? <p className="text-muted">{t("noCourts")}</p> : null}

      <div className="grid gap-4 md:grid-cols-2">
        {courts.map((court) => {
          const list = entries.filter((e) => e.court_id === court.id);
          return (
            <Card key={court.id} data-testid={`agenda-${court.name}`}>
              <h3 className="font-bold">{court.name}</h3>
              {list.length === 0 ? (
                <p className="mt-2 text-sm text-muted">{t("free")}</p>
              ) : (
                <ul className="mt-3 divide-y divide-ink/10">
                  {list.map((e) => (
                    <li key={e.id} className={`flex items-center justify-between gap-3 py-2 text-sm ${e.status === "cancelled" ? "opacity-50" : ""}`}>
                      <div>
                        <p className="font-semibold">
                          {time.format(new Date(e.starts_at))}–{time.format(new Date(e.ends_at))} · {e.who}
                        </p>
                        <p className="text-muted">
                          {e.kind === "block" ? t("block") : e.source === "app" ? t("fromApp") : t("fromClub")}
                          {e.price_cents !== null && e.currency ? ` · ${formatMoney(e.price_cents, e.currency, locale)}` : ""}
                          {e.note ? ` · ${e.note}` : ""}
                        </p>
                      </div>
                      {e.status === "cancelled" ? (
                        <Badge>{t("cancelled")}</Badge>
                      ) : canBook || (e.kind === "block" && canBlock) ? (
                        <form action={cancelClubBooking}>
                          <input type="hidden" name="id" value={e.id} />
                          <button type="submit" className="font-semibold text-red-700 hover:underline">
                            {t("cancel")}
                          </button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>

      {canBlock && courts.length > 0 ? (
        <Card>
          <h2 className="text-lg font-bold">{t("addTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("addHelp")}</p>
          <div className="mt-4">
            <AgendaForm courts={courts} date={date} timeZone={tz} canBook={canBook} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

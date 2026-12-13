import { formatMoney } from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { bookableDates, dayAvailability, loadBookingClub } from "@/lib/booking";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ date?: string; d?: string }>;
};

export default async function BookPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  const supabase = await createClient();
  const club = await loadBookingClub(supabase, slug);
  if (!club) notFound();
  const t = await getTranslations("Booking");

  const dates = bookableDates(club);
  const date = query.date && dates.includes(query.date) ? query.date : dates[0]!;
  const durations = [...club.settings.durations].sort((a, b) => a - b);
  const duration = durations.includes(Number(query.d)) ? Number(query.d) : durations.includes(90) ? 90 : durations[0]!;
  const availability = await dayAvailability(supabase, club, date, duration);

  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const longDay = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const href = (q: { date?: string; d?: number }) => ({
    pathname: `/clubs/${slug}/book`,
    query: { date: q.date ?? date, d: String(q.d ?? duration) },
  });
  const totalFree = availability.reduce((n, a) => n + a.slots.length, 0);

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <Link href={`/clubs/${slug}`} className="text-sm font-semibold text-muted hover:text-ink">
        ← {club.org.name}
      </Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight">{t("title")}</h1>
      <p className="mt-1 text-muted">{t("subtitle", { timeZone: club.org.time_zone })}</p>

      <nav aria-label={t("chooseDay")} className="mt-6 overflow-x-auto">
        <ul className="flex min-w-max gap-2">
          {dates.map((d) => (
            <li key={d}>
              <Link
                href={href({ date: d })}
                aria-current={d === date ? "date" : undefined}
                data-testid={`day-${d}`}
                className={cn(
                  "inline-block rounded-xl border px-3 py-2 text-sm font-semibold capitalize",
                  d === date ? "border-petrol bg-petrol text-brand-ink" : "border-ink/15 bg-surface hover:border-ink",
                )}
              >
                {dayFormat.format(new Date(`${d}T00:00:00Z`))}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t("duration")}</span>
        {durations.map((d) => (
          <Link
            key={d}
            href={href({ d })}
            aria-current={d === duration ? "true" : undefined}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-semibold",
              d === duration ? "border-ink bg-brand text-brand-ink" : "border-ink/15 bg-surface hover:border-ink",
            )}
          >
            {t("minutes", { n: d })}
          </Link>
        ))}
      </div>

      <h2 className="mt-8 text-lg font-bold capitalize">{longDay.format(new Date(`${date}T00:00:00Z`))}</h2>
      {totalFree === 0 ? <p className="mt-2 text-muted">{t("noSlots")}</p> : null}

      <div className="mt-4 space-y-4">
        {availability.map(({ court, slots }) => (
          <Card key={court.id} data-testid={`court-slots-${court.name}`}>
            <h3 className="font-bold">
              {court.name}
              {court.is_panoramic ? <span className="font-normal text-muted"> · {t("panoramic")}</span> : null}
            </h3>
            {slots.length === 0 ? (
              <p className="mt-2 text-sm text-muted">{t("courtFull")}</p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-2">
                {slots.map((s) => (
                  <li key={s.start}>
                    <Link
                      href={{
                        pathname: `/clubs/${slug}/book/confirm`,
                        query: { court: court.id, start: s.startsAt, d: String(duration) },
                      }}
                      className="inline-flex flex-col items-center rounded-xl border border-ink/15 bg-surface px-3 py-2 text-sm hover:border-ink hover:bg-brand/20"
                    >
                      <span className="font-bold">{s.start}</span>
                      <span className="text-xs text-muted">{formatMoney(s.priceCents!, club.org.currency, locale)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>
    </main>
  );
}

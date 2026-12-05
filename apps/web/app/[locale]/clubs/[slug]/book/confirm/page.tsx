import { cancellationTerms, computePriceCents, defaultLevelRange, formatMoney, minutesToTime, utcToLocal } from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { loadBookingClub } from "@/lib/booking";
import { ConfirmBookingChoice } from "@/components/match-forms";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ court?: string; start?: string; d?: string }>;
};

export default async function ConfirmPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const q = await searchParams;
  const path = `/clubs/${slug}/book/confirm?court=${q.court ?? ""}&start=${encodeURIComponent(q.start ?? "")}&d=${q.d ?? ""}`;
  const { supabase, user } = await requireUser(locale, path);
  const club = await loadBookingClub(supabase, slug);
  if (!club) notFound();

  const court = club.courts.find((c) => c.id === q.court);
  const startsAt = q.start ? new Date(q.start) : null;
  const minutes = Number(q.d);
  if (!court || !startsAt || Number.isNaN(startsAt.getTime()) || !club.settings.durations.includes(minutes)) notFound();

  const t = await getTranslations("Booking");
  const { data: myLevel } = await supabase
    .from("player_sport_profiles")
    .select("level")
    .eq("user_id", user.id)
    .eq("sport_id", court.sport_id)
    .maybeSingle();
  const range = defaultLevelRange(Number(myLevel?.level ?? 3));
  const local = utcToLocal(startsAt, club.org.time_zone);
  const price = computePriceCents(club.priceRules, {
    courtId: court.id,
    date: local.date,
    start: minutesToTime(local.minutes),
    durationMinutes: minutes,
  });
  const terms = cancellationTerms(startsAt, club.settings.free_cancel_hours, club.settings.late_cancel_refund_percent);
  const when = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: club.org.time_zone,
  });
  const ends = new Date(startsAt.getTime() + minutes * 60000);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: club.org.time_zone });

  return (
    <main className="mx-auto w-full max-w-lg px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight">{t("confirmTitle")}</h1>
      <Card className="mt-6">
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t("club")}</dt>
            <dd className="text-right font-semibold">{club.org.name}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t("court")}</dt>
            <dd className="text-right font-semibold">{court.name}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t("when")}</dt>
            <dd className="text-right font-semibold capitalize" data-testid="confirm-when">
              {when.format(startsAt)} – {time.format(ends)}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t("duration")}</dt>
            <dd className="text-right font-semibold">{t("minutes", { n: minutes })}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-ink/10 pt-3 text-base">
            <dt className="font-bold">{t("total")}</dt>
            <dd className="font-black" data-testid="confirm-price">
              {price === null ? "—" : formatMoney(price, club.org.currency, locale)}
            </dd>
          </div>
        </dl>
      </Card>
      <p className="mt-4 text-sm text-muted">{t("payAtClub")}</p>
      <p className="mt-2 text-sm text-muted">
        {club.settings.free_cancel_hours > 0
          ? t("cancelPolicy", { hours: club.settings.free_cancel_hours, percent: club.settings.late_cancel_refund_percent })
          : t("cancelAnytime")}
        {terms.late ? ` ${t("alreadyLate")}` : ""}
      </p>
      <div className="mt-6">
        <ConfirmBookingChoice
          courtId={court.id}
          startsAt={startsAt.toISOString()}
          minutes={minutes}
          hasLevel={Boolean(myLevel)}
          defaultMin={range.min}
          defaultMax={range.max}
        />
      </div>
      <Link
        href={{ pathname: `/clubs/${slug}/book`, query: { date: local.date, d: String(minutes) } }}
        className="mt-4 inline-block text-sm font-semibold text-muted hover:text-ink"
      >
        ← {t("back")}
      </Link>
    </main>
  );
}

import { cancellationTerms, formatMoney } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cancelMyBooking } from "@/app/actions/booking";
import { Alert, Badge, buttonClass, Card, PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";

type MyBooking = {
  id: string;
  status: "confirmed" | "cancelled";
  starts_at: string;
  ends_at: string;
  price_cents: number | null;
  currency: string | null;
  court_name: string;
  club_name: string;
  club_slug: string;
  time_zone: string;
  free_cancel_hours: number;
  late_cancel_refund_percent: number;
};

export default async function MyBookingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { created } = await searchParams;
  const { supabase } = await requireUser(locale, "/account/bookings");
  const t = await getTranslations("MyBookings");

  const { data } = await supabase.rpc("get_my_bookings");
  const bookings = (data ?? []) as MyBooking[];
  const now = new Date();
  const upcoming = bookings.filter((b) => new Date(b.ends_at) > now).reverse();
  const past = bookings.filter((b) => new Date(b.ends_at) <= now);

  const row = (b: MyBooking, showCancel: boolean) => {
    const start = new Date(b.starts_at);
    const when = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: b.time_zone,
    }).format(start);
    const terms = cancellationTerms(start, b.free_cancel_hours, b.late_cancel_refund_percent, now);
    return (
      <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-4" data-testid={`booking-${b.id}`}>
        <div>
          <p className="font-semibold">
            <Link href={`/clubs/${b.club_slug}`} className="hover:underline">
              {b.club_name}
            </Link>{" "}
            · {b.court_name}
          </p>
          <p className="text-sm capitalize text-muted">{when}</p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {b.price_cents !== null && b.currency ? <span className="font-semibold">{formatMoney(b.price_cents, b.currency, locale)}</span> : null}
          <Badge tone={b.status === "confirmed" ? "success" : "neutral"}>{t(`status.${b.status}`)}</Badge>
          {showCancel && b.status === "confirmed" && terms.canCancel ? (
            <form action={cancelMyBooking}>
              <input type="hidden" name="id" value={b.id} />
              <button type="submit" className="font-semibold text-red-700 hover:underline" title={terms.late ? t("lateWarning", { percent: terms.refundPercent }) : t("freeCancel")}>
                {t("cancel")}
              </button>
            </form>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <PageShell title={t("title")} wide>
      <div className="space-y-6">
        {created ? <Alert tone="success">{t("created")}</Alert> : null}
        <Card>
          <h2 className="text-lg font-bold">{t("upcoming")}</h2>
          {upcoming.length === 0 ? (
            <div className="mt-2">
              <p className="text-sm text-muted">{t("none")}</p>
            </div>
          ) : (
            <ul className="mt-2 divide-y divide-ink/10">{upcoming.map((b) => row(b, true))}</ul>
          )}
        </Card>
        {past.length > 0 ? (
          <Card>
            <h2 className="text-lg font-bold">{t("past")}</h2>
            <ul className="mt-2 divide-y divide-ink/10">{past.map((b) => row(b, false))}</ul>
          </Card>
        ) : null}
        <Link href="/account" className={buttonClass.secondary}>
          ← {t("backToAccount")}
        </Link>
      </div>
    </PageShell>
  );
}

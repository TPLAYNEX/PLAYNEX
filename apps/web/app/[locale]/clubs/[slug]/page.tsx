import { formatMoney, priceRange, weeklySchedule, type PriceRule } from "@playnex/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { ReportLink } from "@/components/report-link";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string; slug: string }> };

const hhmm = (t: string) => (t.startsWith("24") ? "24:00" : t.slice(0, 5));

async function loadClub(slug: string) {
  const supabase = await createClient();
  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, slug, status, currency, time_zone, email, phone, image_path")
    .eq("slug", slug)
    .eq("status", "active")
    .maybeSingle();
  if (!org) return null;

  const [{ data: venue }, { data: courts }, { data: hours }, { data: rules }] = await Promise.all([
    supabase.from("venues").select("name, address_line, city, postal_code, phone").eq("organization_id", org.id).order("created_at").limit(1).maybeSingle(),
    supabase.from("courts").select("id, name, court_type, is_panoramic, has_lighting").eq("organization_id", org.id).eq("is_active", true).order("sort_order").order("name"),
    supabase.from("venue_opening_hours").select("weekday, opens_at, closes_at").eq("organization_id", org.id),
    supabase.from("price_rules").select("id, court_id, weekdays, starts_at, ends_at, price_per_hour_cents, customer_type, valid_from, valid_to, priority").eq("organization_id", org.id),
  ]);
  const imageUrl = org.image_path ? supabase.storage.from("club-images").getPublicUrl(org.image_path as string).data.publicUrl : null;
  return { org, venue, courts: courts ?? [], hours: hours ?? [], rules: rules ?? [], imageUrl };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const club = await loadClub(slug);
  if (!club) return {};
  const city = club.venue?.city ? ` · ${club.venue.city}` : "";
  return { title: `${club.org.name}${city} · PuntoLab` };
}

export default async function PublicClubPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const club = await loadClub(slug);
  if (!club) notFound();
  const t = await getTranslations("PublicClub");
  const tDays = await getTranslations("Weekdays");
  const tCourt = await getTranslations("ClubPanel.courts");

  const { org, venue, courts, hours, rules, imageUrl } = club;
  const schedule = weeklySchedule(hours.map((h) => ({ weekday: h.weekday, opensAt: h.opens_at, closesAt: h.closes_at })));
  const range = priceRange(
    rules.map(
      (r): PriceRule => ({
        id: r.id,
        courtId: r.court_id,
        weekdays: r.weekdays,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        pricePerHourCents: r.price_per_hour_cents,
        customerType: r.customer_type,
        validFrom: r.valid_from,
        validTo: r.valid_to,
        priority: r.priority,
      }),
    ),
  );
  const money = (c: number) => formatMoney(c, org.currency, locale);
  const address = [venue?.address_line, [venue?.postal_code, venue?.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagen pública del club
        <img src={imageUrl} alt={org.name} className="mb-6 h-48 w-full rounded-3xl object-cover sm:h-64" data-testid="club-image" />
      ) : null}
      <p className="text-sm font-semibold uppercase tracking-wider text-muted">{t("eyebrow")}</p>
      <h1 className="mt-1 text-4xl font-black tracking-tight">{org.name}</h1>
      {address ? <p className="mt-2 text-muted">{address}</p> : null}
      <Link href={`/clubs/${org.slug}/book`} className={`${buttonClass.primary} mt-4`}>
        {t("bookButton")}
      </Link>

      <div className="mt-8 grid gap-6 md:grid-cols-3">
        <Card>
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">{t("price")}</h2>
          <p className="mt-2 text-2xl font-black" data-testid="price-range">
            {range ? (range.min === range.max ? money(range.min) : `${money(range.min)} – ${money(range.max)}`) : "—"}
          </p>
          <p className="mt-1 text-sm text-muted">{t("perHour")}</p>
        </Card>
        <Card>
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">{t("courts")}</h2>
          <p className="mt-2 text-2xl font-black">{courts.length}</p>
          <p className="mt-1 text-sm text-muted">{t("padel")}</p>
        </Card>
        <Card>
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">{t("contact")}</h2>
          <p className="mt-2 text-sm">{venue?.phone ?? org.phone ?? "—"}</p>
          {org.email ? <p className="mt-1 break-all text-sm">{org.email}</p> : null}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="text-lg font-bold">{t("hours")}</h2>
          <dl className="mt-3 divide-y divide-ink/10 text-sm">
            {schedule.map((h, i) => (
              <div key={i} className="flex justify-between py-2">
                <dt>{tDays(String(i + 1))}</dt>
                <dd className={h ? "font-semibold" : "text-muted"}>{h ? `${hhmm(h.opensAt)} – ${hhmm(h.closesAt)}` : t("closed")}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <h2 className="text-lg font-bold">{t("courtsTitle")}</h2>
          {courts.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t("noCourts")}</p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/10 text-sm">
              {courts.map((c) => (
                <li key={c.id} className="py-2">
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-muted">
                    {" "}
                    · {tCourt(`types.${c.court_type}`)}
                    {c.is_panoramic ? ` · ${tCourt("panoramic")}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-petrol p-6 text-brand-ink">
        <p className="text-lg font-bold">{t("bookCta")}</p>
        <Link href={`/clubs/${org.slug}/book`} className={buttonClass.brand}>
          {t("bookButton")}
        </Link>
      </div>
      <div className="mt-8">
        <ReportLink kind="club" targetId={org.id} />
      </div>
    </main>
  );
}

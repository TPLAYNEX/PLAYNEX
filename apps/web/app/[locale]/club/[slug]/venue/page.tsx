import { getTranslations } from "next-intl/server";
import { deleteClosure } from "@/app/actions/club";
import { ClosureForm, OpeningHoursForm, VenueForm, type HoursRow, type VenueValues } from "@/components/club-forms";
import { Alert, Card } from "@/components/ui";
import { getClubContext } from "@/lib/club";

export default async function VenuePage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const { supabase, org, canManage } = await getClubContext(locale, slug, "/venue");
  const t = await getTranslations("ClubPanel");

  const { data: venue } = await supabase
    .from("venues")
    .select("id, organization_id, name, address_line, city, postal_code, phone")
    .eq("organization_id", org.id)
    .order("created_at")
    .limit(1)
    .maybeSingle();

  if (!venue) return <Alert tone="error">{t("venue.missing")}</Alert>;

  const [{ data: hours }, { data: closures }] = await Promise.all([
    supabase.from("venue_opening_hours").select("weekday, opens_at, closes_at").eq("venue_id", venue.id),
    supabase.from("venue_closures").select("id, starts_on, ends_on, reason").eq("venue_id", venue.id).order("starts_on"),
  ]);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });

  return (
    <div className="space-y-6">
      {!canManage ? <Alert>{t("readOnly")}</Alert> : null}
      <Card>
        <h2 className="text-lg font-bold">{t("venue.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("venue.subtitle")}</p>
        <div className="mt-5">
          <VenueForm venue={venue as VenueValues} />
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">{t("hours.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("hours.subtitle", { timeZone: org.time_zone })}</p>
        <div className="mt-5">
          <OpeningHoursForm venueId={venue.id} organizationId={org.id} hours={(hours ?? []) as HoursRow[]} />
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">{t("closures.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("closures.subtitle")}</p>
        {closures && closures.length > 0 ? (
          <ul className="mt-4 divide-y divide-ink/10">
            {closures.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                <span>
                  <strong>{dateFormat.format(new Date(c.starts_on))}</strong>
                  {c.ends_on !== c.starts_on ? <> – <strong>{dateFormat.format(new Date(c.ends_on))}</strong></> : null}
                  {c.reason ? <span className="text-muted"> · {c.reason}</span> : null}
                </span>
                <form action={deleteClosure}>
                  <input type="hidden" name="id" value={c.id} />
                  <button type="submit" className="font-semibold text-red-700 hover:underline">
                    {t("delete")}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-muted">{t("closures.empty")}</p>
        )}
        <div className="mt-5">
          <ClosureForm venueId={venue.id} organizationId={org.id} />
        </div>
      </Card>
    </div>
  );
}

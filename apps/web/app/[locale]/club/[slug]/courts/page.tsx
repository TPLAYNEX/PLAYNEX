import { getTranslations } from "next-intl/server";
import { deleteCourt, deleteCourtWindow, toggleCourt } from "@/app/actions/club";
import { CourtForm, CourtWindowForm } from "@/components/club-forms";
import { Alert, Badge, Card } from "@/components/ui";
import { getClubContext } from "@/lib/club";

type Court = {
  id: string;
  name: string;
  court_type: "indoor" | "outdoor" | "covered";
  is_panoramic: boolean;
  has_lighting: boolean;
  is_active: boolean;
};

export default async function CourtsPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const { supabase, org, canManage } = await getClubContext(locale, slug, "/courts");
  const t = await getTranslations("ClubPanel");

  const [{ data: venue }, { data }] = await Promise.all([
    supabase.from("venues").select("id").eq("organization_id", org.id).order("created_at").limit(1).maybeSingle(),
    supabase
      .from("courts")
      .select("id, name, court_type, is_panoramic, has_lighting, is_active")
      .eq("organization_id", org.id)
      .order("sort_order")
      .order("name"),
  ]);
  const courts = (data ?? []) as Court[];
  const { data: win } = await supabase.from("court_availability").select("id, court_id, weekday, opens_at, closes_at").eq("organization_id", org.id).order("weekday").order("opens_at");
  const windows = (win ?? []) as { id: string; court_id: string; weekday: number; opens_at: string; closes_at: string }[];
  const ta = await getTranslations("ClubPanel.availability");
  const tw = await getTranslations("Weekdays");

  return (
    <div className="space-y-6">
      {!canManage ? <Alert>{t("readOnly")}</Alert> : null}
      <Card>
        <h2 className="text-lg font-bold">{t("courts.title", { count: courts.length })}</h2>
        {courts.length === 0 ? (
          <p className="mt-2 text-sm text-muted">{t("courts.empty")}</p>
        ) : (
          <ul className="mt-4 divide-y divide-ink/10">
            {courts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid={`court-${c.name}`}>
                <div>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-sm text-muted">
                    {t(`courts.types.${c.court_type}`)}
                    {c.is_panoramic ? ` · ${t("courts.panoramic")}` : ""}
                    {c.has_lighting ? ` · ${t("courts.lighting")}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-sm">
                  <Badge tone={c.is_active ? "success" : "neutral"}>{c.is_active ? t("courts.active") : t("courts.inactive")}</Badge>
                  <form action={toggleCourt}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="active" value={String(!c.is_active)} />
                    <button type="submit" className="font-semibold hover:underline">
                      {c.is_active ? t("courts.deactivate") : t("courts.activate")}
                    </button>
                  </form>
                  <form action={deleteCourt}>
                    <input type="hidden" name="id" value={c.id} />
                    <button type="submit" className="font-semibold text-red-700 hover:underline">
                      {t("delete")}
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {courts.length ? (
        <Card data-testid="court-availability">
          <h2 className="text-lg font-bold">{ta("title")}</h2>
          <p className="mt-1 text-sm text-muted">{ta("help")}</p>
          <ul className="mt-3 divide-y divide-ink/10">
            {courts.map((c) => {
              const mine = windows.filter((w) => w.court_id === c.id);
              return (
                <li key={c.id} className="py-3">
                  <details>
                    <summary className="flex cursor-pointer items-center justify-between gap-2">
                      <span className="font-semibold">{c.name}</span>
                      <span className="text-xs text-muted">{mine.length ? ta("windows", { n: mine.length }) : ta("venueHours")}</span>
                    </summary>
                    <div className="mt-3 space-y-3">
                      {mine.length ? (
                        <ul className="space-y-1 text-sm">
                          {mine.map((w) => (
                            <li key={w.id} className="flex items-center justify-between gap-2 rounded-lg bg-mist px-3 py-1.5">
                              <span>
                                {tw(String(w.weekday) as "1")} · {w.opens_at.slice(0, 5)}–{w.closes_at.slice(0, 5)}
                              </span>
                              {canManage ? (
                                <form action={deleteCourtWindow}>
                                  <input type="hidden" name="id" value={w.id} />
                                  <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                                    {t("delete")}
                                  </button>
                                </form>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {canManage ? <CourtWindowForm courtId={c.id} /> : null}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      {venue ? (
        <Card>
          <h2 className="text-lg font-bold">{t("courts.addTitle")}</h2>
          <div className="mt-4">
            <CourtForm venueId={venue.id} organizationId={org.id} nextName={t("courts.defaultName", { n: courts.length + 1 })} />
          </div>
        </Card>
      ) : (
        <Alert tone="error">{t("venue.missing")}</Alert>
      )}
    </div>
  );
}

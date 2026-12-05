import { getTranslations } from "next-intl/server";
import { deleteCourt, toggleCourt } from "@/app/actions/club";
import { CourtForm } from "@/components/club-forms";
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

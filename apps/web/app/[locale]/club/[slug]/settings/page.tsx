import { getTranslations } from "next-intl/server";
import { BookingSettingsForm, type SettingsValues } from "@/components/club-forms";
import { Alert, Card } from "@/components/ui";
import { getClubContext } from "@/lib/club";

export default async function SettingsPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const { supabase, org, canManage } = await getClubContext(locale, slug, "/settings");
  const t = await getTranslations("ClubPanel");

  const { data } = await supabase
    .from("booking_settings")
    .select("durations, slot_step_minutes, min_advance_minutes, max_advance_days, free_cancel_hours, late_cancel_refund_percent")
    .eq("organization_id", org.id)
    .maybeSingle();

  const settings: SettingsValues = data ?? {
    durations: [60, 90, 120],
    slot_step_minutes: 30,
    min_advance_minutes: 0,
    max_advance_days: 14,
    free_cancel_hours: 24,
    late_cancel_refund_percent: 0,
  };

  return (
    <div className="space-y-6">
      {!canManage ? <Alert>{t("readOnly")}</Alert> : null}
      <Card>
        <h2 className="text-lg font-bold">{t("settings.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("settings.subtitle")}</p>
        <div className="mt-5">
          <BookingSettingsForm organizationId={org.id} settings={settings} />
        </div>
      </Card>
    </div>
  );
}

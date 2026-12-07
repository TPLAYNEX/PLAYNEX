import { getTranslations } from "next-intl/server";
import { BookingSettingsForm, type SettingsValues } from "@/components/club-forms";
import { connectStripe, setOnlinePayments } from "@/app/actions/payments";
import { Alert, buttonClass, Card } from "@/components/ui";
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

  const [{ data: platformPayments }, { data: payOrg }] = await Promise.all([
    supabase.rpc("payments_enabled"),
    supabase.from("organizations").select("stripe_account_id, online_payments_enabled").eq("id", org.id).single(),
  ]);
  const tp = await getTranslations("ClubPanel.payments");

  return (
    <div className="space-y-6">
      <Card data-testid="online-payments">
        <h2 className="text-lg font-bold">{tp("title")}</h2>
        {!platformPayments ? (
          <p className="mt-2 text-sm text-muted">{tp("platformOff")}</p>
        ) : !payOrg?.stripe_account_id ? (
          <>
            <p className="mt-2 text-sm text-muted">{tp("connectHelp")}</p>
            {canManage ? (
              <form action={connectStripe} className="mt-3">
                <input type="hidden" name="organizationId" value={org.id} />
                <button type="submit" className={buttonClass.primary}>
                  {tp("connect")}
                </button>
              </form>
            ) : null}
          </>
        ) : (
          <>
            <p className="mt-2 text-sm">{payOrg.online_payments_enabled ? tp("on") : tp("connectedOff")}</p>
            {canManage ? (
              <form action={setOnlinePayments} className="mt-3">
                <input type="hidden" name="organizationId" value={org.id} />
                <input type="hidden" name="enabled" value={payOrg.online_payments_enabled ? "0" : "1"} />
                <button type="submit" className={payOrg.online_payments_enabled ? buttonClass.secondary : buttonClass.brand}>
                  {payOrg.online_payments_enabled ? tp("disable") : tp("enable")}
                </button>
              </form>
            ) : null}
          </>
        )}
      </Card>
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

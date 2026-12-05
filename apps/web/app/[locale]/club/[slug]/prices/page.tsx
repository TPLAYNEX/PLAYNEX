import { formatMoney } from "@playnex/core";
import { getTranslations } from "next-intl/server";
import { deletePriceRule } from "@/app/actions/club";
import { PriceRuleForm } from "@/components/club-forms";
import { Alert, Badge, Card } from "@/components/ui";
import { getClubContext } from "@/lib/club";

type Rule = {
  id: string;
  name: string;
  weekdays: number[];
  starts_at: string;
  ends_at: string;
  price_per_hour_cents: number;
  customer_type: "general" | "member";
  court_id: string | null;
};

const hhmm = (t: string) => (t.startsWith("24") ? "24:00" : t.slice(0, 5));

export default async function PricesPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const { supabase, org, canManage } = await getClubContext(locale, slug, "/prices");
  const t = await getTranslations("ClubPanel");
  const tDays = await getTranslations("WeekdaysShort");

  const [{ data: rulesData }, { data: courtsData }] = await Promise.all([
    supabase
      .from("price_rules")
      .select("id, name, weekdays, starts_at, ends_at, price_per_hour_cents, customer_type, court_id")
      .eq("organization_id", org.id)
      .order("starts_at"),
    supabase.from("courts").select("id, name").eq("organization_id", org.id).order("sort_order").order("name"),
  ]);
  const rules = (rulesData ?? []) as Rule[];
  const courts = (courtsData ?? []) as { id: string; name: string }[];
  const courtName = (id: string | null) => (id ? (courts.find((c) => c.id === id)?.name ?? "—") : t("prices.allCourts"));

  return (
    <div className="space-y-6">
      {!canManage ? <Alert>{t("readOnly")}</Alert> : null}
      <Card>
        <h2 className="text-lg font-bold">{t("prices.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("prices.subtitle")}</p>
        {rules.length === 0 ? (
          <p className="mt-4 text-sm text-muted">{t("prices.empty")}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-ink/10 text-xs uppercase text-muted">
                <tr>
                  <th className="py-2 pr-3">{t("prices.name")}</th>
                  <th className="py-2 pr-3">{t("prices.days")}</th>
                  <th className="py-2 pr-3">{t("prices.hoursCol")}</th>
                  <th className="py-2 pr-3">{t("prices.courts")}</th>
                  <th className="py-2 pr-3 text-right">{t("prices.perHour")}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {rules.map((r) => (
                  <tr key={r.id} data-testid={`price-${r.name}`}>
                    <td className="py-3 pr-3 font-semibold">
                      {r.name} {r.customer_type === "member" ? <Badge>{t("prices.customers.member")}</Badge> : null}
                    </td>
                    <td className="py-3 pr-3">{[...r.weekdays].sort().map((d) => tDays(String(d))).join(" ")}</td>
                    <td className="py-3 pr-3">
                      {hhmm(r.starts_at)}–{hhmm(r.ends_at)}
                    </td>
                    <td className="py-3 pr-3">{courtName(r.court_id)}</td>
                    <td className="py-3 pr-3 text-right font-semibold">{formatMoney(r.price_per_hour_cents, org.currency, locale)}</td>
                    <td className="py-3 text-right">
                      <form action={deletePriceRule}>
                        <input type="hidden" name="id" value={r.id} />
                        <button type="submit" className="font-semibold text-red-700 hover:underline">
                          {t("delete")}
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-bold">{t("prices.addTitle")}</h2>
        <p className="mt-1 text-sm text-muted">{t("prices.addHelp")}</p>
        <div className="mt-4">
          <PriceRuleForm organizationId={org.id} courts={courts} currency={org.currency} />
        </div>
      </Card>
    </div>
  );
}

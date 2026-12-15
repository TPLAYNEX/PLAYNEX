import type { OrganizationStatus } from "@playnex/core";
import { formatMoney } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { setOrganizationStatus } from "@/app/actions/admin";
import { Badge, buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

type Organization = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  country_code: string;
  email: string | null;
  created_at: string;
};

const statusTone = { pending: "warning", active: "success", suspended: "danger" } as const;

export default async function AdminPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase } = await requireAdmin(locale);

  const t = await getTranslations("Admin");
  const tStatus = await getTranslations("Status");

  const { data } = await supabase
    .from("organizations")
    .select("id, name, slug, status, country_code, email, created_at")
    .order("status", { ascending: true })
    .order("created_at", { ascending: false });

  const organizations = (data ?? []) as Organization[];
  const pending = organizations.filter((o) => o.status === "pending").length;
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  const { data: m } = await supabase.rpc("admin_metrics");
  const metrics = (m ?? {}) as Record<string, number> & { signups_by_day?: Record<string, number> };
  const tm = await getTranslations("Admin.metrics");
  const cards: [string, string][] = [
    ["users", String(metrics.users ?? 0)],
    ["users_30d", String(metrics.users_30d ?? 0)],
    ["active_30d", String(metrics.active_30d ?? 0)],
    ["clubs_active", String(metrics.clubs_active ?? 0)],
    ["bookings_30d", String(metrics.bookings_30d ?? 0)],
    ["booking_value_30d", formatMoney(Number(metrics.booking_value_30d ?? 0), "EUR", locale)],
    ["matches_open", String(metrics.matches_open ?? 0)],
    ["matches_played_30d", String(metrics.matches_played_30d ?? 0)],
    ["tournaments_active", String(metrics.tournaments_active ?? 0)],
    ["americanos_30d", String(metrics.americanos_30d ?? 0)],
    ["reports_open", String(metrics.reports_open ?? 0)],
    ["suspended", String(metrics.suspended ?? 0)],
  ];
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10));
  const signups = days.map((d) => metrics.signups_by_day?.[d] ?? 0);
  const maxSignups = Math.max(1, ...signups);

  // Informe interno «Lo que contiene PuntoLab» (antes estaba en el inicio)
  const { data: ps } = await supabase.rpc("platform_stats");
  const stats = (ps ?? {}) as Record<string, number>;
  const th = await getTranslations("Home");
  const contents: [string, string][] = [
    [String(stats.strokes ?? 36), th("facts.strokes")],
    ["7", th("facts.families")],
    ["4", th("facts.rankings")],
    ["3", th("facts.views")],
    ["100 km", th("facts.radius")],
  ];
  const live = (["clubs", "countries", "courts", "players", "bookings", "matches", "tournaments", "analyses"] as const).map((k) => [k, stats[k] ?? 0] as const);

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6" data-testid="admin-metrics">
        {cards.map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-surface p-4 shadow-sm">
            <dt className="text-xs font-semibold text-muted">{tm(k)}</dt>
            <dd className="mt-1 text-2xl font-black text-petrol">{v}</dd>
          </div>
        ))}
      </dl>
      <Card data-testid="admin-contents">
        <h2 className="font-bold">{th("factsTitle")}</h2>
        <p className="text-xs text-muted">{tm("internal")}</p>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {contents.map(([v, label]) => (
            <div key={label} className="rounded-xl bg-mist p-3">
              <dd className="text-2xl font-black text-petrol">{v}</dd>
              <dt className="text-xs text-muted">{label}</dt>
            </div>
          ))}
        </dl>
        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-ink/10 pt-3 text-sm">
          {live.map(([k, n]) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <dd className="text-lg font-black">{n.toLocaleString(locale)}</dd>
              <dt className="text-muted">{th(`live.${k}`)}</dt>
            </div>
          ))}
        </dl>
      </Card>
      <Card>
        <h2 className="font-bold">{tm("signups")}</h2>
        <div className="mt-3 flex h-20 items-end gap-0.5" role="img" aria-label={tm("signups")}>
          {signups.map((n, i) => (
            <div key={days[i]} className="flex-1 rounded-t bg-brand" style={{ height: `${Math.max(2, (n / maxSignups) * 80)}px` }} title={`${days[i]} · ${n}`} />
          ))}
        </div>
      </Card>
      <h2 className="text-lg font-bold">{t("subtitle", { pending })}</h2>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-ink/10 text-xs uppercase text-muted">
            <tr>
              <th className="px-4 py-3">{t("organization")}</th>
              <th className="px-4 py-3">{t("country")}</th>
              <th className="px-4 py-3">{t("created")}</th>
              <th className="px-4 py-3">{t("status")}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/10">
            {organizations.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  {t("empty")}
                </td>
              </tr>
            ) : null}
            {organizations.map((org) => (
              <tr key={org.id} data-testid={`org-${org.slug}`}>
                <td className="px-4 py-3">
                  <Link href={`/club/${org.slug}`} className="font-semibold underline-offset-4 hover:underline">
                    {org.name}
                  </Link>
                  <p className="text-xs text-muted">{org.email}</p>
                </td>
                <td className="px-4 py-3">{org.country_code}</td>
                <td className="px-4 py-3">{dateFormat.format(new Date(org.created_at))}</td>
                <td className="px-4 py-3">
                  <Badge tone={statusTone[org.status]}>{tStatus(org.status)}</Badge>
                </td>
                <td className="px-4 py-3 text-right">
                  <form action={setOrganizationStatus} className="inline-flex gap-2">
                    <input type="hidden" name="id" value={org.id} />
                    {org.status !== "active" ? (
                      <button name="status" value="active" className={buttonClass.primary}>
                        {t("verify")}
                      </button>
                    ) : null}
                    {org.status !== "suspended" ? (
                      <button name="status" value="suspended" className={buttonClass.secondary}>
                        {t("suspend")}
                      </button>
                    ) : null}
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

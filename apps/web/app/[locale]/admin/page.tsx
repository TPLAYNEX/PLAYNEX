import type { OrganizationStatus } from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { setOrganizationStatus } from "@/app/actions/admin";
import { Badge, buttonClass, Card, PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getPlatformRole, requireUser } from "@/lib/auth";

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
  const { supabase, user } = await requireUser(locale, "/admin");
  if (!(await getPlatformRole(supabase, user.id))) notFound();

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

  return (
    <PageShell title={t("title")} subtitle={t("subtitle", { pending })} wide>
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
    </PageShell>
  );
}

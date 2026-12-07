import { getLocale, getTranslations } from "next-intl/server";
import { AdminUserActions } from "@/components/admin-forms";
import { Badge, buttonClass, Card, Input } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

type AdminUser = {
  id: string;
  email: string;
  name: string;
  created_at: string;
  last_sign_in_at: string | null;
  level: number | null;
  level_source: string | null;
  matches_played: number;
  platform_role: "super_admin" | "support" | "finance" | null;
  suspended_at: string | null;
  suspended_reason: string | null;
  clubs: number;
  bookings: number;
};

export default async function AdminUsersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { locale } = await params;
  const { q = "" } = await searchParams;
  const { supabase, role } = await requireAdmin(locale, "/admin/users");
  const t = await getTranslations("Admin.users");
  const tRole = await getTranslations("PlatformRoles");
  const loc = await getLocale();
  const df = new Intl.DateTimeFormat(loc, { dateStyle: "medium" });
  const nf = new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const { data } = await supabase.rpc("admin_list_users", { p_query: q, p_limit: 100 });
  const users = (data ?? []) as AdminUser[];

  return (
    <div className="space-y-4">
      <form className="flex gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder={t("searchPlaceholder")} aria-label={t("search")} className="mt-0" />
        <button type="submit" className={buttonClass.primary}>
          {t("search")}
        </button>
      </form>
      <p className="text-sm text-muted">{t("count", { n: users.length })}</p>
      <div className="space-y-3">
        {users.map((u) => (
          <Card key={u.id} data-testid={`user-${u.email}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Link href={`/players/${u.id}`} className="font-bold hover:underline">
                  {u.name}
                </Link>
                <p className="text-sm text-muted">{u.email}</p>
                <p className="mt-1 text-xs text-muted">
                  {t("since", { date: df.format(new Date(u.created_at)) })}
                  {u.last_sign_in_at ? ` · ${t("lastSeen", { date: df.format(new Date(u.last_sign_in_at)) })}` : ""}
                  {" · "}
                  {t("stats", { bookings: u.bookings, matches: u.matches_played, clubs: u.clubs })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {u.platform_role ? <Badge tone="warning">{tRole(u.platform_role)}</Badge> : null}
                {u.suspended_at ? <Badge tone="danger">{t("suspended")}</Badge> : null}
                <Badge>{u.level !== null ? `${t("level")} ${nf.format(Number(u.level))}` : t("noLevel")}</Badge>
              </div>
            </div>
            {u.suspended_reason ? <p className="mt-2 text-sm text-red-700">{u.suspended_reason}</p> : null}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-petrol">{t("manage")}</summary>
              <div className="mt-3">
                <AdminUserActions
                  userId={u.id}
                  suspended={Boolean(u.suspended_at)}
                  level={u.level}
                  platformRole={u.platform_role}
                  canSetRole={role === "super_admin"}
                />
              </div>
            </details>
          </Card>
        ))}
      </div>
    </div>
  );
}

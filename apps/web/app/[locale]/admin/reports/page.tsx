import { getLocale, getTranslations } from "next-intl/server";
import { ResolveReportForm } from "@/components/admin-forms";
import { Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

type Report = {
  id: string;
  kind: "player" | "club" | "match" | "tournament" | "americano" | "other";
  target_id: string | null;
  target_name: string | null;
  target_slug: string | null;
  message: string;
  status: "open" | "resolved" | "dismissed";
  created_at: string;
  resolution_note: string | null;
  reporter_id: string;
  reporter_name: string;
  reporter_email: string;
};

const targetHref = (r: Report) => {
  if (!r.target_id) return null;
  switch (r.kind) {
    case "player":
      return `/players/${r.target_id}`;
    case "club":
      return r.target_slug ? `/clubs/${r.target_slug}` : null;
    case "match":
      return `/matches/${r.target_id}`;
    case "tournament":
      return `/tournaments/${r.target_id}`;
    case "americano":
      return `/americanos/${r.target_id}`;
    default:
      return null;
  }
};

export default async function AdminReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { locale } = await params;
  const { status: s } = await searchParams;
  const status = s === "resolved" || s === "dismissed" ? s : "open";
  const { supabase } = await requireAdmin(locale, "/admin/reports");
  const t = await getTranslations("Admin.reports");
  const tk = await getTranslations("Report.kinds");
  const loc = await getLocale();
  const df = new Intl.DateTimeFormat(loc, { dateStyle: "medium", timeStyle: "short" });
  const { data } = await supabase.rpc("admin_list_reports", { p_status: status });
  const reports = (data ?? []) as Report[];

  return (
    <div className="space-y-4">
      <nav className="flex gap-2" aria-label={t("title")}>
        {(["open", "resolved", "dismissed"] as const).map((x) => (
          <Link
            key={x}
            href={{ pathname: "/admin/reports", query: x === "open" ? {} : { status: x } }}
            aria-current={status === x ? "page" : undefined}
            className={cn("rounded-full px-4 py-2 text-sm font-bold", status === x ? "bg-petrol text-brand-ink" : "bg-surface hover:bg-mist")}
          >
            {t(`status.${x}`)}
          </Link>
        ))}
      </nav>
      {reports.length === 0 ? <p className="text-muted">{t("empty")}</p> : null}
      {reports.map((r) => {
        const href = targetHref(r);
        return (
          <Card key={r.id} data-testid={`report-${r.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
              <p>
                <span className="font-bold">{tk(r.kind)}</span>
                {r.target_name || href ? (
                  <>
                    {" · "}
                    {href ? (
                      <Link href={href} className="text-petrol underline">
                        {r.target_name ?? t("view")}
                      </Link>
                    ) : (
                      r.target_name
                    )}
                  </>
                ) : null}
              </p>
              <p className="text-muted">{df.format(new Date(r.created_at))}</p>
            </div>
            <p className="mt-2 whitespace-pre-line">{r.message}</p>
            <p className="mt-2 text-xs text-muted">{t("by", { name: r.reporter_name, email: r.reporter_email })}</p>
            {r.resolution_note ? <p className="mt-2 rounded-lg bg-mist p-2 text-sm">{r.resolution_note}</p> : null}
            <div className="mt-3">
              <ResolveReportForm reportId={r.id} status={r.status} />
            </div>
          </Card>
        );
      })}
    </div>
  );
}

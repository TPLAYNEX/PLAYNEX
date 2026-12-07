import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { requireAdmin } from "@/lib/admin";

type Entry = { id: number; at: string; action: string; entity: string; entity_id: string | null; actor: string | null; new_data: unknown };

export default async function AdminActivityPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { supabase } = await requireAdmin(locale, "/admin/activity");
  const t = await getTranslations("Admin.activity");
  const loc = await getLocale();
  const df = new Intl.DateTimeFormat(loc, { dateStyle: "short", timeStyle: "short" });
  const { data } = await supabase.rpc("admin_activity", { p_limit: 200 });
  const entries = (data ?? []) as Entry[];
  return (
    <Card className="overflow-x-auto p-0">
      <p className="px-4 pt-4 text-sm text-muted">{t("help")}</p>
      <table className="mt-2 w-full text-left text-sm">
        <thead className="border-b border-ink/10 text-xs uppercase text-muted">
          <tr>
            <th className="px-4 py-2">{t("when")}</th>
            <th className="px-4 py-2">{t("who")}</th>
            <th className="px-4 py-2">{t("what")}</th>
            <th className="px-4 py-2">{t("detail")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/10">
          {entries.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap px-4 py-2 text-muted">{df.format(new Date(e.at))}</td>
              <td className="px-4 py-2">{e.actor ?? t("system")}</td>
              <td className="px-4 py-2">
                <span className="font-semibold">{e.action}</span> · {e.entity}
              </td>
              <td className="max-w-md truncate px-4 py-2 font-mono text-xs text-muted">
                {e.new_data ? JSON.stringify(e.new_data).slice(0, 160) : e.entity_id}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {entries.length === 0 ? <p className="p-4 text-muted">{t("empty")}</p> : null}
    </Card>
  );
}

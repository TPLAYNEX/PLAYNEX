import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { markNotificationsRead } from "@/app/actions/team";
import { buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";

type Notice = { id: string; kind: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };

/** Avisos dentro de la app (torneos cerca, tareas del entrenador). */
export default async function NotificationsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase } = await requireUser(locale, "/account/notifications");
  const t = await getTranslations("Notifications");
  const format = await getFormatter();
  const { data } = await supabase.from("notifications").select("id, kind, title, body, link, created_at, read_at").order("created_at", { ascending: false }).limit(100);
  const items = (data ?? []) as Notice[];
  const unread = items.some((n) => !n.read_at);

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-black tracking-tight">{t("title")}</h1>
        {unread ? (
          <form action={markNotificationsRead}>
            <button type="submit" className={buttonClass.secondary}>{t("markRead")}</button>
          </form>
        ) : null}
      </div>
      <Card className="mt-6">
        {items.length ? (
          <ul className="divide-y divide-ink/10">
            {items.map((n) => (
              <li key={n.id} className="py-3">
                <p className="text-xs font-bold uppercase tracking-wider text-brand-dark">
                  {t(n.kind === "task" ? "task" : "tournament")}
                  {!n.read_at ? <span className="ml-2 inline-block h-2 w-2 rounded-full bg-brand" aria-label={t("new")} /> : null}
                </p>
                {n.link ? (
                  <Link href={n.link} className="font-semibold hover:underline">{n.title}</Link>
                ) : (
                  <p className="font-semibold">{n.title}</p>
                )}
                {n.body ? <p className="text-sm text-muted">{n.body}</p> : null}
                <p className="text-xs text-muted">{format.dateTime(new Date(n.created_at), { dateStyle: "medium", timeStyle: "short" })}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("empty")}</p>
        )}
      </Card>
    </main>
  );
}

import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { toggleTaskDone } from "@/app/actions/team";
import { Badge, buttonClass, Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";

type Task = {
  id: string; kind: "technical" | "tactical"; title: string; body: string | null; due_on: string | null;
  status: "pending" | "done"; created_at: string; organizations: { name: string } | null;
};

/** Tareas que me ha enviado mi entrenador. */
export default async function MyTasksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/account/tasks");
  const t = await getTranslations("Team");
  const format = await getFormatter();
  const { data } = await supabase
    .from("team_tasks")
    .select("id, kind, title, body, due_on, status, created_at, organizations(name)")
    .eq("assignee_id", user.id)
    .order("status", { ascending: false })
    .order("created_at", { ascending: false });
  const tasks = (data ?? []) as unknown as Task[];

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight">{t("myTitle")}</h1>
      <p className="mt-1 text-muted">{t("mySubtitle")}</p>
      <Card className="mt-6">
        {tasks.length ? (
          <ul className="divide-y divide-ink/10" data-testid="my-tasks">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className={task.status === "done" ? "font-semibold text-muted line-through" : "font-semibold"}>{task.title}</p>
                  <p className="text-sm text-muted">
                    {task.organizations?.name ?? ""} · {t(task.kind)}
                    {task.due_on ? ` · ${t("due", { date: format.dateTime(new Date(`${task.due_on}T12:00:00Z`), { dateStyle: "medium" }) })}` : ""}
                  </p>
                  {task.body ? <p className="mt-1 whitespace-pre-line text-sm">{task.body}</p> : null}
                </div>
                <form action={toggleTaskDone} className="flex items-center gap-2">
                  <Badge tone={task.status === "done" ? "success" : "warning"}>{t(task.status)}</Badge>
                  <input type="hidden" name="id" value={task.id} />
                  <input type="hidden" name="done" value={task.status === "done" ? "0" : "1"} />
                  <button type="submit" className={buttonClass.secondary}>{task.status === "done" ? t("markPending") : t("markDone")}</button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("myEmpty")}</p>
        )}
      </Card>
    </main>
  );
}

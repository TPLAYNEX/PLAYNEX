import { getFormatter, getTranslations } from "next-intl/server";
import { deleteTeamTask } from "@/app/actions/team";
import { TeamTaskForm } from "@/components/team-forms";
import { Alert, Badge, Card } from "@/components/ui";
import { getClubContext } from "@/lib/club";

type Task = {
  id: string; assignee_id: string; coach_id: string; kind: "technical" | "tactical"; title: string; body: string | null;
  due_on: string | null; status: "pending" | "done"; created_at: string;
};

/** «Equipo»: el entrenador envía tareas técnicas o tácticas a su gente y ve si las han hecho. */
export default async function TeamTasksPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const { supabase, user, org, role, platformRole } = await getClubContext(locale, slug, "/tasks");
  const t = await getTranslations("Team");
  const format = await getFormatter();
  const canSend = role === "owner" || role === "manager" || role === "coach";

  const [{ data: rec }, { data: taskData }] = await Promise.all([
    canSend ? supabase.rpc("team_task_recipients", { p_org_id: org.id }) : Promise.resolve({ data: [] }),
    supabase.from("team_tasks").select("id, assignee_id, coach_id, kind, title, body, due_on, status, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(100),
  ]);
  const recipients = (rec ?? []) as { user_id: string; name: string; source: "member" | "student" }[];
  const tasks = (taskData ?? []) as Task[];
  const names = new Map(recipients.map((r) => [r.user_id, r.name]));

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="text-lg font-bold">{t("title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
        <div className="mt-4">
          {canSend ? (
            recipients.length ? (
              <TeamTaskForm organizationId={org.id} recipients={recipients} />
            ) : (
              <Alert>{t("noRecipients")}</Alert>
            )
          ) : (
            <Alert>{platformRole ? t("onlyCoachesPlatform") : t("onlyCoaches")}</Alert>
          )}
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">{t("sent")}</h2>
        {tasks.length ? (
          <ul className="mt-3 divide-y divide-ink/10" data-testid="team-tasks">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{task.title}</p>
                  <p className="text-sm text-muted">
                    {names.get(task.assignee_id) ?? t("someone")} · {t(task.kind)}
                    {task.due_on ? ` · ${t("due", { date: format.dateTime(new Date(`${task.due_on}T12:00:00Z`), { dateStyle: "medium" }) })}` : ""}
                  </p>
                  {task.body ? <p className="mt-1 whitespace-pre-line text-sm">{task.body}</p> : null}
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={task.status === "done" ? "success" : "warning"}>{t(task.status)}</Badge>
                  {task.coach_id === user.id ? (
                    <form action={deleteTeamTask}>
                      <input type="hidden" name="id" value={task.id} />
                      <button type="submit" className="text-sm font-semibold text-red-700 hover:underline">{t("delete")}</button>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">{t("noTasks")}</p>
        )}
      </Card>
    </div>
  );
}

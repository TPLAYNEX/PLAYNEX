import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge, Card, cn } from "@/components/ui";
import { SessionDoneForm } from "@/components/vision/forms";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import type { StoredPlan } from "@/lib/vision";

type Session = { id: string; week: number; position: number; exercises: { exercise_id: string; name: string; minutes: number }[]; done_at: string | null; effort: number | null; feeling: string | null };

export default async function VisionPlanPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/plan");
  const t = await getTranslations("Vision.plan");
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const { data } = await supabase.from("vision_plans").select("*").eq("user_id", user.id).eq("status", "active").maybeSingle();
  const plan = data as StoredPlan | null;
  const [{ data: sessionsData }, { data: lib }] = plan
    ? await Promise.all([
        supabase.from("vision_plan_sessions").select("*").eq("plan_id", plan.id).order("week").order("position"),
        supabase.from("vision_exercises").select("id, description, equipment"),
      ])
    : [{ data: [] }, { data: [] }];
  const sessions = (sessionsData ?? []) as Session[];
  const exInfo = new Map(((lib ?? []) as { id: string; description: string; equipment: string | null }[]).map((e) => [e.id, e]));
  const done = sessions.filter((s) => s.done_at).length;

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link href="/vision" className="text-sm font-semibold text-muted hover:text-ink">
        ← PuntoLab Vision
      </Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      {!plan ? (
        <p className="mt-4 text-muted">{t("none")}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted">
            {plan.reason} · {t("reevaluate", { date: df.format(new Date(`${plan.reevaluate_on}T12:00:00Z`)) })} · {t("progress", { done, total: sessions.length })}
          </p>
          <Card className="mt-6">
            <h2 className="font-bold">{t("focus")}</h2>
            <ol className="mt-2 space-y-3">
              {plan.focus.map((f) => (
                <li key={f.indicator} className="text-sm">
                  <p className="font-semibold">
                    {f.label} <Badge>{t(`decisions.${f.decision}`)}</Badge>
                  </p>
                  <p className="text-muted">{t("target", { value: f.targetValue })}</p>
                  <p className="text-xs text-muted">{f.reason}</p>
                </li>
              ))}
            </ol>
          </Card>
          <div className="mt-4 space-y-3">
            {sessions.map((s) => (
              <Card key={s.id} className={cn(s.done_at && "opacity-70")} data-testid={`session-${s.week}-${s.position}`}>
                <div className="flex items-center justify-between">
                  <h3 className="font-bold">{t("session", { week: s.week, n: s.position })}</h3>
                  {s.done_at ? <Badge tone="success">{t("doneBadge")}</Badge> : null}
                </div>
                <ul className="mt-2 space-y-2 text-sm">
                  {s.exercises.map((e) => (
                    <li key={e.exercise_id}>
                      <span className="font-semibold">{e.name}</span> · {t("minutes", { n: e.minutes })}
                      {exInfo.get(e.exercise_id) ? <span className="block text-muted">{exInfo.get(e.exercise_id)!.description}</span> : null}
                    </li>
                  ))}
                </ul>
                {!s.done_at ? <SessionDoneForm sessionId={s.id} /> : null}
              </Card>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

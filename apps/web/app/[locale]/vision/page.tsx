import { RETIRED_AREAS } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge, buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { respondCoach } from "@/app/actions/vision";
import { LearnChat } from "@/components/vision/learn-chat";
import { canCoach, type StoredEvaluation, type StoredPlan } from "@/lib/vision";

export default async function VisionHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision");
  const t = await getTranslations("Vision");
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  const [{ data: evals }, { data: plan }] = await Promise.all([
    supabase
      .from("vision_evaluations")
      .select("id, analysis_id, overall, confidence, areas, created_at, vision_analyses!inner(superseded_by)")
      .eq("user_id", user.id)
      // Una evaluación hecha con el golpe equivocado y ya corregida no cuenta en el progreso
      .is("vision_analyses.superseded_by", null)
      .order("created_at", { ascending: false })
      .limit(12),
    supabase.from("vision_plans").select("id, focus, reevaluate_on, status").eq("user_id", user.id).eq("status", "active").maybeSingle(),
  ]);
  // Análisis que OpenAI está evaluando (o que fallaron): se pueden abrir para ver su progreso o reintentar
  const { data: jobs } = await supabase
    .from("vision_ai_jobs")
    .select("analysis_id, status, created_at")
    .eq("user_id", user.id)
    .neq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(5);
  const coach = await canCoach(supabase, user.id);
  const { data: qs } = await supabase.from("vision_questions").select("question").eq("user_id", user.id).order("created_at", { ascending: false }).limit(6);
  const recent = [...new Set((qs ?? []).map((r) => r.question as string))];
  const { data: acc } = await supabase.rpc("vision_my_account");
  const account = ((acc ?? []) as { plan: string; used: number; free_limit: number; unlimited: boolean }[])[0];
  const { data: links } = await supabase.rpc("vision_my_coaching");
  const mine = ((links ?? []) as { player_id: string; coach_id: string; coach_name: string; status: string }[]).filter((l) => l.player_id === user.id);
  const invites = mine.filter((l) => l.status === "pending");
  const myCoaches = mine.filter((l) => l.status === "active");
  const evaluations = (evals ?? []) as Pick<StoredEvaluation, "id" | "analysis_id" | "overall" | "confidence" | "areas" | "created_at">[];
  const last = evaluations[0];
  const activePlan = plan as Pick<StoredPlan, "id" | "focus" | "reevaluate_on"> | null;
  const series = [...evaluations].reverse().filter((e) => e.overall !== null);

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      {/* Pista de pádel de fondo en toda la página (ilustración propia) */}
      <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- ilustración propia en SVG */}
        <img src="/images/vision-court.svg" alt="" className="h-full w-full object-cover opacity-60" />
        <div className="absolute inset-0 bg-gradient-to-b from-paper/40 via-paper/60 to-paper/90" />
      </div>
      <section className="relative overflow-hidden rounded-3xl border border-brand/25 bg-paper/40 backdrop-blur-[2px]" data-testid="vision-hero">
        <div className="relative flex flex-col gap-4 p-4 sm:p-8">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-brand-dark">GNOHUB Vision</p>
            <h1 className="text-2xl font-black tracking-tight text-petrol sm:text-4xl">{t("title")}</h1>
            <p className="mt-1 max-w-xl text-ink/85">{locale === "es" ? "Elige el golpe y sube un vídeo. Recibirás tu nota, qué corregir y un chat para resolver dudas." : t("subtitle")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/vision/new" className={`${buttonClass.brand} min-h-12 w-full sm:w-auto`}>
              {t("newAnalysis")}
            </Link>
            {last && locale === "es" ? (
              <Link href={`/vision/analysis/${last.analysis_id}`} className={`${buttonClass.secondary} min-h-12 w-full sm:w-auto`}>
                Ver mi último golpe y preguntar
              </Link>
            ) : null}
            {account?.unlimited ? (
              <Link href="/vision/tutorials" className={buttonClass.secondary} data-testid="vision-tutorials-link">
                {t("tutorials")}
              </Link>
            ) : null}
            {coach ? (
              <Link href="/vision/coach" className={buttonClass.secondary} data-testid="vision-coach-area">
                {t("coachArea")}
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      <p className="mt-4 rounded-xl bg-mist p-3 text-sm">{t("honesty")}</p>
      {account ? (
        <p className="mt-2 rounded-xl border border-brand/40 bg-brand/10 p-3 text-sm" data-testid="vision-account">
          {coach
            ? t("plans.coach")
            : account.plan === "pro"
              ? t("plans.proActive")
              : t("plans.freeStatus", { used: Math.min(account.used, account.free_limit), n: account.free_limit })}
        </p>
      ) : null}

      {invites.length || myCoaches.length ? (
        <div className="mt-4 space-y-2" data-testid="vision-coach-links">
          {invites.map((l) => (
            <div key={l.coach_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand/40 bg-brand/10 p-3 text-sm">
              <span>{t("inviteFrom", { name: l.coach_name })}</span>
              <span className="flex gap-2">
                <form action={respondCoach}>
                  <input type="hidden" name="coach" value={l.coach_id} />
                  <input type="hidden" name="accept" value="1" />
                  <button type="submit" className={buttonClass.primary}>{t("accept")}</button>
                </form>
                <form action={respondCoach}>
                  <input type="hidden" name="coach" value={l.coach_id} />
                  <button type="submit" className={buttonClass.secondary}>{t("decline")}</button>
                </form>
              </span>
            </div>
          ))}
          {myCoaches.map((l) => (
            <div key={l.coach_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-mist p-3 text-sm">
              <span>{t("yourCoach", { name: l.coach_name })}</span>
              <form action={respondCoach}>
                <input type="hidden" name="coach" value={l.coach_id} />
                <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">{t("unlinkCoach")}</button>
              </form>
            </div>
          ))}
        </div>
      ) : null}

      {(jobs ?? []).length ? (
        <div className="mt-6 space-y-2" data-testid="vision-jobs">
          {((jobs ?? []) as { analysis_id: string; status: string; created_at: string }[]).map((j) => (
            <Link key={j.analysis_id} href={`/vision/analysis/${j.analysis_id}`} className="flex items-center justify-between gap-2 rounded-xl bg-mist p-3 text-sm font-semibold hover:bg-mist/70">
              <span>{j.status === "failed" ? t("jobFailed", { date: df.format(new Date(j.created_at)) }) : t("jobRunning", { date: df.format(new Date(j.created_at)) })}</span>
              <span aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card data-testid="vision-last">
          <h2 className="font-bold">{t("lastEvaluation")}</h2>
          {last ? (
            <>
              <p className="mt-2 text-5xl font-black text-petrol">{last.overall !== null ? nf.format(Number(last.overall)) : "—"}<span className="text-lg text-muted"> /10</span></p>
              <p className="text-xs text-muted">{df.format(new Date(last.created_at))}</p>
              <ul className="mt-3 space-y-1 text-sm">
                {last.areas.filter((a) => !RETIRED_AREAS.includes(a.code) && a.score !== null).map((a) => (
                  <li key={a.code} className="flex justify-between">
                    <span>{a.name}</span>
                    <span className="font-bold">{nf.format(Number(a.score))}</span>
                  </li>
                ))}
              </ul>
              <Link href={`/vision/analysis/${last.analysis_id}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-petrol hover:underline">
                {t("viewReport")} →
              </Link>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("noEvaluations")}</p>
          )}
        </Card>
        <Card data-testid="vision-plan">
          <h2 className="font-bold">{t("currentPlan")}</h2>
          {activePlan ? (
            <>
              <ul className="mt-2 space-y-2 text-sm">
                {activePlan.focus.map((f) => (
                  <li key={f.indicator}>
                    <span className="font-semibold">{f.label}</span>
                    <span className="block text-muted">{t("target", { value: f.targetValue })}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">{t("reevaluate", { date: df.format(new Date(`${activePlan.reevaluate_on}T12:00:00Z`)) })}</p>
              <Link href="/vision/plan" className="mt-3 inline-block text-sm font-bold text-petrol hover:underline">
                {t("viewPlan")} →
              </Link>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("noPlan")}</p>
          )}
        </Card>
      </div>

      <div className="mt-6">
        <LearnChat recent={recent} />
      </div>

      {series.length > 1 ? (
        <Card className="mt-4">
          <h2 className="font-bold">{t("evolution")}</h2>
          <div className="mt-4 flex h-32 items-end gap-2" role="img" aria-label={t("evolution")}>
            {series.map((e) => (
              <div key={e.id} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs font-bold">{nf.format(Number(e.overall))}</span>
                <div className="w-full rounded-t bg-petrol" style={{ height: `${(Number(e.overall) / 10) * 96}px` }} />
                <span className="text-[10px] text-muted">{df.format(new Date(e.created_at)).slice(0, 6)}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {evaluations.length > 0 ? (
        <Card className="mt-4">
          <h2 className="font-bold">{t("history")}</h2>
          <ul className="mt-2 divide-y divide-ink/10 text-sm">
            {evaluations.map((e) => (
              <li key={e.id} className="flex items-center justify-between py-2">
                <Link href={`/vision/analysis/${e.analysis_id}`} className="hover:underline">
                  {df.format(new Date(e.created_at))}
                </Link>
                <Badge>{e.overall !== null ? `${nf.format(Number(e.overall))} /10` : t("notEvaluable")}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </main>
  );
}

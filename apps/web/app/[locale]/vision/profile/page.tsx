import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, PageShell } from "@/components/ui";
import { RequestCoachForm, VisionProfileForm } from "@/components/vision/forms";
import { Badge } from "@/components/ui";
import { PlayerEvaluation } from "@/components/vision/player-evaluation";
import { requireUser } from "@/lib/auth";
import { playerContext } from "@/lib/vision";

export default async function VisionProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/profile");
  const t = await getTranslations("Vision.profile");
  const ctx = await playerContext(supabase, user.id);
  const tm = await getTranslations("Vision.methodology");
  const { data: links } = await supabase.rpc("vision_my_coaching");
  type Link = { player_id: string; coach_name: string; coach_username: string | null; status: string; methodology_name: string | null; custom_strokes: number };
  const mine = ((links ?? []) as Link[]).filter((l) => l.player_id === user.id);
  // Se aplica la del entrenador vinculado que haya personalizado golpes; si no, la base
  const applied = mine.filter((l) => l.status === "active" && l.custom_strokes > 0);
  const waiting = mine.filter((l) => l.status === "requested" || l.status === "pending");
  return (
    <PageShell title={t("title")} subtitle={t("subtitle")} wide>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4">
          <h2 className="text-xl font-black text-petrol">{t("profileColumn")}</h2>
          <Card data-testid="applied-methodology">
            <h3 className="text-sm font-bold uppercase tracking-wider text-brand-dark">{tm("appliedTitle")}</h3>
            {applied.length ? (
              <ul className="mt-2 space-y-1">
                {applied.map((l) => (
                  <li key={l.coach_username ?? l.coach_name}>
                    <p className="text-lg font-black">{l.methodology_name ?? tm("coachDefaultName", { coach: l.coach_name })}</p>
                    <p className="text-sm text-muted">
                      {tm("assignedBy", { coach: l.coach_name })}
                      {l.coach_username ? ` · @${l.coach_username}` : ""} · {tm("customStrokes", { n: l.custom_strokes })}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p className="mt-2 text-lg font-black">{tm("base")}</p>
                <p className="text-sm text-muted">{tm("baseHelp")}</p>
              </>
            )}
            {waiting.length ? (
              <ul className="mt-3 space-y-1 text-sm">
                {waiting.map((l) => (
                  <li key={l.coach_username ?? l.coach_name} className="flex flex-wrap items-center gap-2">
                    <span>{l.coach_name}{l.coach_username ? ` · @${l.coach_username}` : ""}</span>
                    <Badge tone="warning">{l.status === "requested" ? tm("waitingCoach") : tm("waitingYou")}</Badge>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 border-t border-ink/10 pt-4">
              <h4 className="font-semibold">{tm("requestTitle")}</h4>
              <div className="mt-2">
                <RequestCoachForm />
              </div>
            </div>
          </Card>
          <Card>
            <VisionProfileForm
              initial={{
                experienceYears: ctx.profile?.experience_years !== undefined && ctx.profile?.experience_years !== null ? Number(ctx.profile.experience_years) : null,
                goals: ctx.profile?.goals ?? [],
                sessionsPerWeek: ctx.sessionsPerWeek,
                sessionMinutes: ctx.sessionMinutes,
                dominantHand: ctx.dominantHand,
              }}
            />
          </Card>
        </section>
        <section className="space-y-4">
          <h2 className="text-xl font-black text-petrol">{t("evaluationColumn")}</h2>
          <PlayerEvaluation supabase={supabase} userId={user.id} locale={locale} />
        </section>
      </div>
    </PageShell>
  );
}

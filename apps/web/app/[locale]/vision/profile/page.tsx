import { getTranslations, setRequestLocale } from "next-intl/server";
import { removeCoach } from "@/app/actions/vision";
import { Card, PageShell } from "@/components/ui";
import { AddCoachForm, VisionProfileForm } from "@/components/vision/forms";
import { PlayerEvaluation } from "@/components/vision/player-evaluation";
import { requireUser } from "@/lib/auth";
import { playerContext } from "@/lib/vision";

export default async function VisionProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/profile");
  const t = await getTranslations("Vision.profile");
  const tco = await getTranslations("Vision.coaches");
  const ctx = await playerContext(supabase, user.id);
  const { data: links } = await supabase.rpc("vision_my_coaching");
  const coaches = ((links ?? []) as { player_id: string; coach_id: string; coach_name: string }[]).filter((l) => l.player_id === user.id);
  return (
    <PageShell title={t("title")} subtitle={t("subtitle")} wide>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4">
          <h2 className="text-xl font-black text-petrol">{t("profileColumn")}</h2>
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
          <Card data-testid="vision-coaches">
            <h3 className="font-bold">{tco("title")}</h3>
            <p className="mt-1 text-sm text-muted">{tco("help")}</p>
            {coaches.length ? (
              <ul className="mt-3 divide-y divide-ink/10 text-sm">
                {coaches.map((c) => (
                  <li key={c.coach_id} className="flex items-center justify-between py-2">
                    <span className="font-semibold">{c.coach_name}</span>
                    <form action={removeCoach}>
                      <input type="hidden" name="id" value={c.coach_id} />
                      <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                        {tco("remove")}
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-3">
              <AddCoachForm />
            </div>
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

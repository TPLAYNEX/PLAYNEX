import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, PageShell } from "@/components/ui";
import { VisionProfileForm } from "@/components/vision/forms";
import { PlayerEvaluation } from "@/components/vision/player-evaluation";
import { requireUser } from "@/lib/auth";
import { playerContext } from "@/lib/vision";

export default async function VisionProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/profile");
  const t = await getTranslations("Vision.profile");
  const ctx = await playerContext(supabase, user.id);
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
        </section>
        <section className="space-y-4">
          <h2 className="text-xl font-black text-petrol">{t("evaluationColumn")}</h2>
          <PlayerEvaluation supabase={supabase} userId={user.id} locale={locale} />
        </section>
      </div>
    </PageShell>
  );
}

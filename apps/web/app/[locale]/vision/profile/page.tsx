import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { VisionProfileForm } from "@/components/vision/forms";
import { requireUser } from "@/lib/auth";
import { playerContext } from "@/lib/vision";

export default async function VisionProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/profile");
  const t = await getTranslations("Vision.profile");
  const ctx = await playerContext(supabase, user.id);
  return (
    <PageShell title={t("title")} subtitle={t("subtitle")}>
      <VisionProfileForm
        initial={{
          experienceYears: ctx.profile?.experience_years !== undefined && ctx.profile?.experience_years !== null ? Number(ctx.profile.experience_years) : null,
          goals: ctx.profile?.goals ?? [],
          sessionsPerWeek: ctx.sessionsPerWeek,
          sessionMinutes: ctx.sessionMinutes,
          dominantHand: ctx.dominantHand,
        }}
      />
    </PageShell>
  );
}

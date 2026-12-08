import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { VisionAnalyzer } from "@/components/vision/analyzer";
import { requireUser } from "@/lib/auth";
import { strokeGuides } from "@/lib/vision";
import { STROKE_CODES } from "@playnex/core";

export default async function NewVisionAnalysis({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/new");
  const t = await getTranslations("Vision.analyzer");
  const guides = await strokeGuides(supabase);
  const { data: acc } = await supabase.rpc("vision_my_account");
  const account = ((acc ?? []) as { plan: string; used: number; free_limit: number; unlimited: boolean }[])[0] ?? { plan: "free", used: 0, free_limit: 3, unlimited: false };
  const active = guides.filter((g) => g.active && g.category !== "other").sort((a, b) => STROKE_CODES.indexOf(a.stroke) - STROKE_CODES.indexOf(b.stroke));
  return (
    <PageShell title={t("pageTitle")} subtitle={t("pageSubtitle")} wide>
      <VisionAnalyzer userId={user.id} account={account} guides={active.map(({ stroke, category }) => ({ stroke, category }))} />
    </PageShell>
  );
}

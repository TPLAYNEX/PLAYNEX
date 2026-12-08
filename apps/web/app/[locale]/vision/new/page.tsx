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
  const active = guides.filter((g) => g.active && g.category !== "other").sort((a, b) => STROKE_CODES.indexOf(a.stroke) - STROKE_CODES.indexOf(b.stroke));
  return (
    <PageShell title={t("pageTitle")} subtitle={t("pageSubtitle")} wide>
      <VisionAnalyzer userId={user.id} guides={active.map(({ stroke, category, required_view, optional_views }) => ({ stroke, category, required_view, optional_views }))} />
    </PageShell>
  );
}

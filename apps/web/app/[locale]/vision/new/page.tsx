import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { VisionAnalyzer } from "@/components/vision/analyzer";
import { requireUser } from "@/lib/auth";

export default async function NewVisionAnalysis({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { user } = await requireUser(locale, "/vision/new");
  const t = await getTranslations("Vision.analyzer");
  return (
    <PageShell title={t("pageTitle")} subtitle={t("pageSubtitle")} wide>
      <VisionAnalyzer userId={user.id} />
    </PageShell>
  );
}

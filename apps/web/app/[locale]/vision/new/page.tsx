import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { AnalysisForm } from "@/components/vision/analysis-form";

export default async function NewVisionAnalysis({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Vision.analyzer");
  return (
    <PageShell title={t("pageTitle")} subtitle={t("pageSubtitle")} wide>
      <AnalysisForm locale={locale} />
    </PageShell>
  );
}

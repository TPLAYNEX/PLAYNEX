import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { LevelForm } from "./level-form";

export default async function LevelPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(locale, "/account/level");
  const t = await getTranslations("Level");

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")}>
      <LevelForm />
    </PageShell>
  );
}

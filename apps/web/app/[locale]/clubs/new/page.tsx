import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { ClubForm } from "./club-form";

export default async function NewClubPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(locale, "/clubs/new");
  const t = await getTranslations("Club");

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")}>
      <ClubForm locale={locale} />
    </PageShell>
  );
}

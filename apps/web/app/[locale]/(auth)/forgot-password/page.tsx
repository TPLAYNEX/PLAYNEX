import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { ForgotForm } from "./forgot-form";

export default async function ForgotPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Forgot");

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")}>
      <ForgotForm />
    </PageShell>
  );
}

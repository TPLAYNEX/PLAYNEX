import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { SignupForm } from "./signup-form";

export default async function SignupPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Signup");

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")}>
      <SignupForm />
      <p className="mt-6 text-sm text-muted">
        {t("haveAccount")}{" "}
        <Link href="/login" className="font-semibold text-ink underline">
          {t("loginLink")}
        </Link>
      </p>
    </PageShell>
  );
}

import { getTranslations, setRequestLocale } from "next-intl/server";
import { Alert, PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { LoginForm } from "./login-form";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string; error?: string }>;
};

export default async function LoginPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { next, error } = await searchParams;
  const t = await getTranslations("Login");

  return (
    <PageShell title={t("title")}>
      {error === "link" ? (
        <div className="mb-6">
          <Alert tone="error">{t("linkError")}</Alert>
        </div>
      ) : null}
      <LoginForm next={next} />
      <div className="mt-6 space-y-2 text-sm text-muted">
        <p>
          <Link href="/forgot-password" className="font-semibold text-ink underline">
            {t("forgot")}
          </Link>
        </p>
        <p>
          {t("noAccount")}{" "}
          <Link href="/signup" className="font-semibold text-ink underline">
            {t("signupLink")}
          </Link>
        </p>
      </div>
    </PageShell>
  );
}

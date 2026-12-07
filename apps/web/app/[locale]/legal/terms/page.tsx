import { setRequestLocale } from "next-intl/server";
import { LegalPage, terms } from "../legal-content";

export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LegalPage doc={terms[locale === "es" ? "es" : "en"]} />;
}

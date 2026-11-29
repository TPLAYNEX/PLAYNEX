import { setRequestLocale } from "next-intl/server";
import { LegalPage, privacy } from "../legal-content";

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LegalPage doc={privacy[locale === "en" ? "en" : "es"]} />;
}

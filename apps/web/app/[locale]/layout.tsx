import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { SiteHeader } from "@/components/site-header";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import localFont from "next/font/local";
import "../globals.css";

// Outfit (licencia SIL OFL), servida desde la propia web: sin llamadas a Google.
const outfit = localFont({
  src: "../fonts/Outfit-Variable.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-outfit",
});

type LayoutProps = {
  children: ReactNode;
  params: Promise<{ locale: string }>;
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Omit<LayoutProps, "children">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Metadata" });
  return {
    title: t("title"),
    description: t("description"),
    icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
    alternates: {
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}`])),
    },
    appleWebApp: { capable: true, title: "PLAYNEX", statusBarStyle: "default" },
  };
}

export const viewport: Viewport = {
  themeColor: "#0c7a47",
};

export default async function LocaleLayout({ children, params }: LayoutProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  const t = await getTranslations("Footer");

  return (
    <html lang={locale} className={outfit.variable}>
      <body className="flex min-h-dvh flex-col">
        <NextIntlClientProvider>
          <SiteHeader />
          <Breadcrumbs />
          <div className="flex-1">{children}</div>
          <footer className="border-t border-ink/10">
            <div className="mx-auto flex max-w-5xl flex-wrap gap-4 px-6 py-6 text-sm text-muted">
              <span>© PLAYNEX</span>
              <Link href="/legal/privacy" className="hover:text-ink">
                {t("privacy")}
              </Link>
              <Link href="/legal/terms" className="hover:text-ink">
                {t("terms")}
              </Link>
              <div className="ml-auto">
                <LanguageSwitcher />
              </div>
            </div>
          </footer>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

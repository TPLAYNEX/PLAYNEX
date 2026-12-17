import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { SiteHeader } from "@/components/site-header";
import { LearnPopup } from "@/components/vision/learn-popup";
import { MobileTabBar } from "@/components/mobile-tab-bar";
import { ScrollTop } from "@/components/scroll-top";
import { getUser } from "@/lib/auth";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { Inter, Manrope } from "next/font/google";
import "../globals.css";

// Diseño F: Manrope en títulos e Inter en textos (licencia SIL OFL). Next las descarga al
// compilar y las sirve desde la propia web: el visitante no hace llamadas a Google.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });
const manrope = Manrope({ subsets: ["latin"], weight: ["600", "700", "800"], display: "swap", variable: "--font-manrope" });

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
    appleWebApp: { capable: true, title: "GNOHUB", statusBarStyle: "black-translucent" },
  };
}

export const viewport: Viewport = {
  themeColor: "#1b2126",
};

export default async function LocaleLayout({ children, params }: LayoutProps) {
  // El chat flotante «¿Qué quieres aprender hoy?» solo para quien ha iniciado sesión
  const { user } = await getUser();
  const loggedIn = Boolean(user);
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  const t = await getTranslations("Footer");

  return (
    <html lang={locale} className={`${inter.variable} ${manrope.variable}`}>
      <body className="flex min-h-dvh flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        <NextIntlClientProvider>
          <SiteHeader />
          <Breadcrumbs />
          <div className="flex-1">{children}</div>
          {loggedIn ? <LearnPopup /> : null}
          <footer className="border-t border-ink/10">
            <div className="mx-auto flex max-w-5xl flex-wrap gap-4 px-6 py-6 text-sm text-muted">
              <span>{t("copyright", { year: new Date().getFullYear() })}</span>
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
          <MobileTabBar loggedIn={loggedIn} />
          <ScrollTop />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

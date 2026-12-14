"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

/**
 * Barra inferior solo en el móvil: acceso rápido a todo y, en el centro y bien grande,
 * «Analizar golpe» (Vision) para grabar o subir el vídeo con un toque.
 */
export function MobileTabBar({ loggedIn }: { loggedIn: boolean }) {
  const t = useTranslations("MobileNav");
  const pathname = usePathname();
  const active = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const item = (href: string, label: string, icon: ReactNode, testId: string) => (
    <Link
      href={href}
      data-testid={testId}
      className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-semibold ${active(href) ? "text-brand" : "text-ink/75"}`}
      aria-current={active(href) ? "page" : undefined}
    >
      {icon}
      {label}
    </Link>
  );
  const icon = (d: ReactNode) => (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  );

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-brand/20 bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      aria-label={t("label")}
      data-testid="mobile-tab-bar"
    >
      <div className="mx-auto flex max-w-md items-end">
        {item("/", t("home"), icon(<><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /></>), "tab-home")}
        {item("/play", t("play"), icon(<><circle cx="12" cy="12" r="8" /><path d="M5 9c4 1 10 1 14 0M5 15c4-1 10-1 14 0" /></>), "tab-play")}
        {/* Botón central: analizar un golpe */}
        <Link
          href="/vision/new"
          data-testid="tab-vision"
          className="-mt-6 flex flex-1 flex-col items-center gap-1 text-[11px] font-bold text-brand"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand text-brand-ink shadow-[0_8px_24px_-6px_rgb(62_240_176/0.7)] ring-4 ring-paper">
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
          </span>
          {t("analyze")}
        </Link>
        {item("/vision", t("vision"), icon(<><path d="M4 19V9M10 19V5M16 19v-7M22 19H2" /></>), "tab-vision-home")}
        {item(loggedIn ? "/account" : "/login", loggedIn ? t("account") : t("login"), icon(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>), "tab-account")}
      </div>
    </nav>
  );
}

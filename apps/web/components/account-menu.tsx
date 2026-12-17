"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { logout } from "@/app/actions/auth";
import { Link, usePathname } from "@/i18n/navigation";
import { buttonClass } from "./ui";

/** «Mi cuenta»: un toque abre el menú con el perfil y todas las opciones de la cuenta. */
export function AccountMenu({ isAdmin, userId, avatarUrl }: { isAdmin: boolean; userId: string; avatarUrl?: string | null }) {
  const t = useTranslations("Account");
  const tn = useTranslations("Nav");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  // Se cierra al cambiar de página, al pulsar fuera o con Escape
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = "block rounded-lg px-3 py-2 text-sm font-semibold hover:bg-mist";
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" className={buttonClass.secondary} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- foto de perfil del propio usuario
          <img src={avatarUrl} alt="" className="mr-2 h-6 w-6 rounded-full object-cover" />
        ) : null}
        {tn("account")}
        <svg viewBox="0 0 20 20" className="ml-1 h-4 w-4" fill="currentColor" aria-hidden="true">
          <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4z" />
        </svg>
      </button>
      {open ? (
        <div role="menu" className="fixed right-4 top-16 z-50 w-64 rounded-2xl border border-brand/30 bg-surface p-2 shadow-xl sm:absolute sm:right-0 sm:top-full sm:mt-2" data-testid="account-menu">
          <Link href="/account" className={`${item} bg-mist`} role="menuitem">{t("menuProfile")}</Link>
          <Link href="/account/bookings" className={item} role="menuitem">{t("myBookings")}</Link>
          <Link href="/account/competitions" className={item} role="menuitem">{t("myCompetitions")}</Link>
          <Link href="/account/tasks" className={item} role="menuitem">{t("myTasks")}</Link>
          <Link href={{ pathname: "/matches", query: { tab: "mine" } }} className={item} role="menuitem">{t("myMatches")}</Link>
          <Link href={`/players/${userId}`} className={item} role="menuitem">{t("myPlayerCard")}</Link>
          <Link href="/vision/profile" className={item} role="menuitem">{t("myVision")}</Link>
          <Link href="/academy" className={item} role="menuitem" data-testid="menu-academy">{tn("academy")}</Link>
          <Link href="/account/notifications" className={item} role="menuitem">{tn("notifications")}</Link>
          <Link href="/account/password" className={item} role="menuitem">{t("changePassword")}</Link>
          {isAdmin ? <Link href="/admin" className={item} role="menuitem">{t("admin")}</Link> : null}
          <form action={logout} className="mt-1 border-t border-ink/10 pt-1">
            <button type="submit" className={`${item} w-full text-left text-red-700`} role="menuitem">{t("logout")}</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

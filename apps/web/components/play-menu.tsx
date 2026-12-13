"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";

/** «Jugar» en la cabecera: desplegable con Jugar, Reservas y Competición (con Ranking dentro). */
export function PlayMenu({ showRanking }: { showRanking: boolean }) {
  const t = useTranslations("Nav");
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
      <button
        type="button"
        className="inline-flex items-center font-semibold hover:text-petrol"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        data-testid="play-menu-button"
      >
        {t("play")}
        <svg viewBox="0 0 20 20" className="ml-0.5 h-4 w-4" fill="currentColor" aria-hidden="true">
          <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4z" />
        </svg>
      </button>
      {open ? (
        <div role="menu" className="fixed left-4 top-16 z-50 w-56 rounded-2xl border border-brand/30 bg-surface p-2 shadow-xl sm:absolute sm:left-0 sm:top-full sm:mt-2" data-testid="play-menu">
          <Link href="/play" className={item} role="menuitem">{t("play")}</Link>
          <Link href="/clubs" className={item} role="menuitem">{t("bookings")}</Link>
          <Link href="/competitions" className={item} role="menuitem">{t("competitions")}</Link>
          {showRanking ? (
            <Link href="/rankings" className={`${item} ml-4 border-l border-brand/30 pl-3 text-muted`} role="menuitem">
              {t("rankings")}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

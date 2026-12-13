"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "./ui";

const Chevron = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 20 20" className={cn("h-4 w-4", className)} fill="currentColor" aria-hidden="true">
    <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4z" />
  </svg>
);

/**
 * «Jugar» en la cabecera: se abre al pasar el ratón (o al tocarlo en el móvil) con Jugar, Reservas
 * y Competición; Competición despliega a su vez Competición y Ranking.
 */
export function PlayMenu({ showRanking }: { showRanking: boolean }) {
  const t = useTranslations("Nav");
  const [open, setOpen] = useState(false);
  const [compOpen, setCompOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const hoverOpened = useRef(false);
  const lastPointer = useRef<string>("");
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();

  // Se cierra al cambiar de página, al pulsar fuera o con Escape
  useEffect(() => {
    setOpen(false);
    setCompOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open) {
      setCompOpen(false);
      return;
    }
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

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };

  const item = "block rounded-lg px-3 py-2 text-sm font-semibold hover:bg-mist";
  return (
    <div
      ref={ref}
      className="relative shrink-0"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        cancelClose();
        if (!open) {
          hoverOpened.current = true;
          setOpen(true);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        cancelClose();
        closeTimer.current = setTimeout(() => setOpen(false), 250);
      }}
    >
      <button
        type="button"
        className="inline-flex items-center font-semibold hover:text-petrol"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          // Si se acaba de abrir al pasar el ratón, el clic no lo cierra
          if (hoverOpened.current) {
            hoverOpened.current = false;
            setOpen(true);
            return;
          }
          setOpen((o) => !o);
        }}
        data-testid="play-menu-button"
      >
        {t("play")}
        <Chevron className="ml-0.5" />
      </button>
      {open ? (
        <div role="menu" className="fixed left-4 top-16 z-50 w-60 rounded-2xl border border-brand/30 bg-surface p-2 shadow-xl sm:absolute sm:left-0 sm:top-full sm:mt-2" data-testid="play-menu">
          <Link href="/play" className={item} role="menuitem">{t("play")}</Link>
          <Link href="/clubs" className={item} role="menuitem">{t("bookings")}</Link>
          <div onPointerEnter={(e) => e.pointerType === "mouse" && setCompOpen(true)}>
            <button
              type="button"
              className={cn(item, "flex w-full items-center justify-between text-left", compOpen && "bg-mist")}
              aria-expanded={compOpen}
              onPointerDown={(e) => (lastPointer.current = e.pointerType)}
              onClick={() => (lastPointer.current === "mouse" ? setCompOpen(true) : setCompOpen((o) => !o))}
              data-testid="play-menu-competitions"
            >
              {t("competitions")}
              <Chevron className={cn("transition", compOpen && "rotate-180")} />
            </button>
            {compOpen ? (
              <div className="ml-3 mt-1 border-l border-brand/30 pl-2" data-testid="play-menu-competitions-sub">
                <Link href="/competitions" className={item} role="menuitem">{t("competitions")}</Link>
                {showRanking ? (
                  <Link href="/rankings" className={item} role="menuitem">{t("rankings")}</Link>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

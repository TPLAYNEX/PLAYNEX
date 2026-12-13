"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { LearnChat } from "./learn-chat";

/**
 * «¿Qué quieres aprender hoy?» flotante: un botón abajo a la derecha en todas las páginas que abre
 * el mismo chat de Vision. En Vision no sale, porque allí el chat ya está abierto en la página.
 */
export function LearnPopup() {
  const t = useTranslations("Vision.learn");
  const tv = useTranslations("Vision");
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // En Vision el chat ya está abierto en la página; en «Nuevo análisis» sobra el botón de análisis
  const showChat = !(pathname === "/vision" || pathname.startsWith("/vision/learn"));
  const showNew = !pathname.startsWith("/vision/new");
  if (!showChat && !showNew) return null;
  const fab =
    "flex items-center gap-2 rounded-full px-4 py-3 text-sm font-bold shadow-[0_10px_30px_-8px_rgb(0_0_0/0.6)] transition hover:brightness-110";

  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-3">
      {showNew && !open ? (
        <Link href="/vision/new" className={`${fab} border border-brand/40 bg-surface text-ink`} data-testid="new-analysis-fab">
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-petrol" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 10l5-3v10l-5-3M4 7h11v10H4z" />
          </svg>
          <span className="hidden sm:inline">{tv("newAnalysis")}</span>
          <span className="sr-only sm:hidden">{tv("newAnalysis")}</span>
        </Link>
      ) : null}
      {open ? (
        <div
          className="w-[min(26rem,calc(100vw-2rem))] shadow-2xl"
          role="dialog"
          aria-label={t("title")}
          data-testid="learn-popup"
        >
          <LearnChat recent={[]} />
        </div>
      ) : null}
      {showChat ? (
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full bg-gradient-to-r from-brand to-[#2ad4e0] px-4 py-3 text-sm font-bold text-brand-ink shadow-[0_10px_30px_-8px_rgb(62_240_176/0.7)] transition hover:brightness-110"
        data-testid="learn-popup-button"
      >
        {open ? (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
        )}
        <span className="hidden sm:inline">{open ? t("close") : t("title")}</span>
      </button>
      ) : null}
    </div>
  );
}

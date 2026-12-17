"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { CoachChat } from "./coach-chat";

/**
 * Botones flotantes abajo a la derecha en todas las páginas:
 *  - «Nuevo análisis» (va a subir un vídeo).
 *  - ENTRENADOR IA: abre el chat general (historial guardado en el servidor: al cerrar y volver,
 *    la conversación sigue ahí). Se puede ampliar a pantalla completa (Vision → Entrenador IA).
 * No sale en Vision ni en su pantalla completa (allí ya está abierto) ni en el informe de un
 * análisis, que tiene su propio chat «Pregunta sobre tu golpe».
 */
export function LearnPopup() {
  const t = useTranslations("Vision.learn");
  const tc = useTranslations("Vision.coach");
  const tv = useTranslations("Vision");
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    setMounted(true);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const showChat = !(pathname === "/vision" || pathname.startsWith("/vision/learn") || pathname.startsWith("/vision/analysis/"));
  const showNew = !pathname.startsWith("/vision/new");
  if (!showChat && !showNew) return null;
  const fab = "flex items-center gap-2 rounded-full px-4 py-3 text-sm font-bold shadow-[0_10px_30px_-8px_rgb(0_0_0/0.6)] transition hover:brightness-110";

  return (
    <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-40 flex flex-col items-end gap-3 md:bottom-4">
      {showChat && mounted ? (
        // Sigue montado al minimizar: no se pierde lo escrito
        <div className={open ? "w-[min(30rem,calc(100vw-2rem))] shadow-2xl" : "hidden"} role="dialog" aria-label={tc("title")} data-testid="learn-popup">
          <div className="mb-2 flex justify-end">
            <button type="button" onClick={() => setOpen(false)} className="rounded-full bg-surface px-3 py-1 text-xs font-bold shadow" data-testid="learn-minimize">
              {t("minimize")}
            </button>
          </div>
          <CoachChat mode="general" compact suggestions={[tc("s1"), tc("s2"), tc("s3"), tc("s4")]} />
        </div>
      ) : null}

      {showNew && !open ? (
        <Link href="/vision/new" className={`${fab} hidden border border-brand/40 bg-surface text-ink md:flex`} data-testid="new-analysis-fab">
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-petrol" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 10l5-3v10l-5-3M4 7h11v10H4z" />
          </svg>
          <span className="hidden sm:inline">{tv("newAnalysis")}</span>
          <span className="sr-only sm:hidden">{tv("newAnalysis")}</span>
        </Link>
      ) : null}

      {showChat && !open ? (
        <button type="button" onClick={() => setOpen(true)} className={`${fab} relative bg-gradient-to-r from-brand to-[#2ad4e0] text-brand-ink`} data-testid="learn-popup-button">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
          <span className="hidden sm:inline">{tc("title")}</span>
          <span className="sr-only sm:hidden">{tc("title")}</span>
        </button>
      ) : null}
    </div>
  );
}

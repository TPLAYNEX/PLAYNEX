"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

/**
 * Botón para volver arriba del todo. Aparece al bajar por la página, a la izquierda (a la derecha
 * están los botones de Vision) y por encima de la barra inferior del móvil.
 */
export function ScrollTop() {
  const t = useTranslations("ScrollTop");
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 600);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
      aria-label={t("label")}
      title={t("label")}
      data-testid="scroll-top"
      className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-petrol text-paper shadow-lg ring-2 ring-brand transition hover:opacity-90 md:bottom-6"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    </button>
  );
}

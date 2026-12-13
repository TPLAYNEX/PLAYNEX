"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";

/** Caja del buscador: al escribir, actualiza los resultados (sin pulsar nada). */
export function SearchBox({ initial }: { initial: string }) {
  const t = useTranslations("Search");
  const [q, setQ] = useState(initial);
  const router = useRouter();
  const pathname = usePathname();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => {
      const v = q.trim();
      router.replace(v ? { pathname, query: { q: v } } : pathname, { scroll: false });
    }, 300);
    return () => clearTimeout(id);
  }, [q, pathname, router]);

  return (
    <div className="relative">
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <label htmlFor="search-q" className="sr-only">
        {t("label")}
      </label>
      <input
        id="search-q"
        type="search"
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("placeholder")}
        className="w-full rounded-2xl border border-brand/30 py-3.5 pl-12 pr-4 text-base outline-none focus:border-brand"
        data-testid="search-input"
      />
    </div>
  );
}

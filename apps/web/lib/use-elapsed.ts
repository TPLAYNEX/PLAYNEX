"use client";

import { useEffect, useRef, useState } from "react";

/** Cronómetro visible: cuenta mientras `running`; al parar conserva el tiempo final (ms). Solo informa, nunca corta. */
export function useElapsed(running: boolean): number | null {
  const start = useRef<number | null>(null);
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    if (!running) {
      if (start.current !== null) setMs(Math.round(performance.now() - start.current));
      start.current = null;
      return;
    }
    start.current = performance.now();
    setMs(0);
    const id = setInterval(() => start.current !== null && setMs(Math.round(performance.now() - start.current)), 250);
    return () => clearInterval(id);
  }, [running]);
  return ms;
}

/** «12,3 s» con la coma decimal según el idioma. */
export const fmtSeconds = (ms: number, locale: string) => (ms / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

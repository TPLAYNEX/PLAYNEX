"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { setInGlobal } from "@/app/actions/vision";
import { cn } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";

/** Interruptor «cuenta en mi evaluación global» / «borrador» de un análisis. */
export function GlobalToggle({ videoId, inGlobal, compact = false }: { videoId: string; inGlobal: boolean; compact?: boolean }) {
  const t = useTranslations("Vision.global");
  const router = useRouter();
  const [value, setValue] = useState(inGlobal);
  const [pending, start] = useTransition();
  const toggle = () => {
    const next = !value;
    setValue(next);
    start(async () => {
      const res = await setInGlobal(videoId, next);
      if (!res.ok) setValue(!next);
      router.refresh();
    });
  };
  return (
    <label
      className={cn(
        "inline-flex cursor-pointer items-center gap-2 rounded-full font-semibold",
        compact ? "text-xs" : "px-3 py-2 text-sm",
        !compact && (value ? "bg-brand/20 text-ink" : "bg-mist text-muted"),
      )}
    >
      <input type="checkbox" checked={value} onChange={toggle} disabled={pending} className="h-4 w-4 accent-petrol" data-testid={`global-${videoId}`} />
      {compact ? t("include") : value ? t("inGlobal") : t("draft")}
    </label>
  );
}

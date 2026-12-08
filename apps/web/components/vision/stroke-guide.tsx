"use client";

import type { GuideStep, PositionCheck } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Badge, cn } from "@/components/ui";

const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const UNIT: Record<string, string> = { contact_height: "×", contact_lateral: "×" };

export type Skeleton = { points: { x: number; y: number; v: number }[]; aspect: number; arm: "left" | "right" | null } | null;

/** Dibujo del esqueleto del jugador en el momento del impacto. */
function SkeletonView({ s, label }: { s: NonNullable<Skeleton>; label: string }) {
  const vis = s.points.filter((p) => p.v >= 0.5);
  const xs = vis.map((p) => p.x * s.aspect);
  const ys = vis.map((p) => p.y);
  const pad = 0.08;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) - minX + pad;
  const h = Math.max(...ys) - minY + pad;
  const arm = s.arm === "left" ? [11, 13, 15] : s.arm === "right" ? [12, 14, 16] : [];
  return (
    <svg viewBox={`${minX} ${minY} ${w} ${h}`} className="mx-auto h-64 w-full max-w-xs rounded-xl bg-ink" role="img" aria-label={label}>
      {BONES.map(([a, b]) => {
        const p = s.points[a];
        const q = s.points[b];
        if (!p || !q || p.v < 0.5 || q.v < 0.5) return null;
        const hit = arm.includes(a) && arm.includes(b);
        return <line key={`${a}-${b}`} x1={p.x * s.aspect} y1={p.y} x2={q.x * s.aspect} y2={q.y} stroke={hit ? "#f5faf9" : "#2bd4c4"} strokeWidth={h / 60} strokeLinecap="round" />;
      })}
      {s.points[0] && s.points[0].v >= 0.5 ? <circle cx={s.points[0].x * s.aspect} cy={s.points[0].y} r={h / 30} fill="#2bd4c4" /> : null}
    </svg>
  );
}

export function StrokeGuidePanel({ steps, checks, skeleton, draft }: { steps: GuideStep[]; checks: PositionCheck[]; skeleton: Skeleton; draft: boolean }) {
  const t = useTranslations("Vision.guide");
  const tm = useTranslations("Vision.metrics");
  const [tab, setTab] = useState<"steps" | "position">("steps");
  const nf = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const range = (c: PositionCheck) => {
    const u = UNIT[c.metric ?? ""] ?? "°";
    if (c.min !== undefined && c.max !== undefined) return `${nf.format(c.min)}–${nf.format(c.max)} ${u}`;
    if (c.min !== undefined) return `≥ ${nf.format(c.min)} ${u}`;
    if (c.max !== undefined) return `≤ ${nf.format(c.max)} ${u}`;
    return "";
  };
  const tone = (s: PositionCheck["status"]) => (s === "ok" ? "success" : s === "improve" ? "warning" : "neutral");

  return (
    <div data-testid="vision-guide">
      <div role="tablist" className="grid grid-cols-2 gap-2">
        {(["steps", "position"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "rounded-xl px-3 py-3 text-sm font-bold transition",
              tab === k ? "bg-petrol text-white" : "bg-mist text-ink hover:bg-mist/70",
            )}
          >
            {t(k)}
          </button>
        ))}
      </div>

      {tab === "steps" ? (
        <ol className="mt-4 space-y-3" role="tabpanel">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-black text-ink">{i + 1}</span>
              <span>
                <span className="block font-semibold">{s.title}</span>
                {s.detail ? <span className="block text-sm text-muted">{s.detail}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="mt-4 space-y-4" role="tabpanel">
          {skeleton ? (
            <figure>
              <SkeletonView s={skeleton} label={t("skeleton")} />
              <figcaption className="mt-1 text-center text-xs text-muted">{t("skeleton")}</figcaption>
            </figure>
          ) : (
            <p className="text-sm text-muted">{t("noSkeleton")}</p>
          )}
          <ul className="divide-y divide-ink/10">
            {checks.map((c, i) => (
              <li key={i} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold uppercase tracking-wider text-muted">{c.phase}</span>
                  <span className="block">{c.cue}</span>
                  {c.metric ? (
                    <span className="block text-xs text-muted">
                      {tm(`${c.metric}.name` as "knee_flexion_p90.name")}: {t("yours")} <b>{c.value === null ? "—" : `${nf.format(c.value)} ${UNIT[c.metric] ?? "°"}`}</b> · {t("target")} {range(c)}
                    </span>
                  ) : null}
                </span>
                <Badge tone={tone(c.status)}>{t(`status.${c.status}`)}</Badge>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">{draft ? t("draft") : t("validated")}</p>
        </div>
      )}
    </div>
  );
}

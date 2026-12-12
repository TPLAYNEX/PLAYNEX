"use client";

import type { GuideStep, PositionCheck } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Badge, cn } from "@/components/ui";

const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30],
];
const UNIT: Record<string, string> = { contact_height: "×", contact_lateral: "×" };

export type Skeleton = {
  /** 2D normalizado (x, y en 0–1) y visibilidad. */
  points: { x: number; y: number; v: number }[];
  aspect: number;
  arm: "left" | "right" | null;
  /** Foto del momento del golpe (enlace temporal). */
  photoUrl: string | null;
} | null;

export type ExplainedCheck = PositionCheck & { explain?: { title: string; body: string } };

/** Esqueleto plano (análisis sin foto del golpe). */
function Skeleton2D({ s, label }: { s: NonNullable<Skeleton>; label: string }) {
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

export type Movement = {
  metrics: { code: string; value: number | null; unit: string; kind: string }[];
  /** Trayectoria de la muñeca que golpea (t relativo al impacto) y el esqueleto en el impacto. */
  path: { t: number; x: number; y: number }[];
} | null;

/** Trayectoria de la muñeca sobre el esqueleto en el impacto: preparación, impacto y terminación. */
function MovementView({ movement, skeleton, label }: { movement: NonNullable<Movement>; skeleton: Skeleton; label: string }) {
  const aspect = skeleton?.aspect ?? 16 / 9;
  const pts = [...movement.path.map((p) => ({ x: p.x * aspect, y: p.y })), ...(skeleton ? skeleton.points.filter((p) => p.v >= 0.5).map((p) => ({ x: p.x * aspect, y: p.y })) : [])];
  if (!pts.length) return null;
  const pad = 0.06;
  const minX = Math.min(...pts.map((p) => p.x)) - pad;
  const minY = Math.min(...pts.map((p) => p.y)) - pad;
  const w = Math.max(...pts.map((p) => p.x)) - minX + pad;
  const h = Math.max(...pts.map((p) => p.y)) - minY + pad;
  const line = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x * aspect},${p.y}`).join(" ");
  const before = movement.path.filter((p) => p.t <= 0);
  const after = movement.path.filter((p) => p.t >= 0);
  const hit = movement.path.find((p) => p.t === 0) ?? before.at(-1);
  return (
    <svg viewBox={`${minX} ${minY} ${w} ${h}`} className="mx-auto h-64 w-full max-w-sm rounded-xl bg-ink" role="img" aria-label={label}>
      {skeleton
        ? BONES.map(([a, b]) => {
            const p = skeleton.points[a];
            const q = skeleton.points[b];
            if (!p || !q || p.v < 0.5 || q.v < 0.5) return null;
            return <line key={`${a}-${b}`} x1={p.x * aspect} y1={p.y} x2={q.x * aspect} y2={q.y} stroke="#4f6670" strokeWidth={h / 80} strokeLinecap="round" />;
          })
        : null}
      <polyline points={line(before)} fill="none" stroke="#f5faf9" strokeWidth={h / 70} strokeDasharray={`${h / 40} ${h / 60}`} strokeLinecap="round" />
      <polyline points={line(after)} fill="none" stroke="#2bd4c4" strokeWidth={h / 60} strokeLinecap="round" />
      {hit ? <circle cx={hit.x * aspect} cy={hit.y} r={h / 30} fill="#2bd4c4" stroke="#f5faf9" strokeWidth={h / 150} /> : null}
    </svg>
  );
}

export function StrokeGuidePanel({
  steps,
  checks,
  skeleton,
  draft,
  positionEnabled,
  movement,
  objective,
}: {
  steps: GuideStep[];
  checks: ExplainedCheck[];
  skeleton: Skeleton;
  draft: boolean;
  positionEnabled: boolean;
  movement: Movement;
  objective?: string | null;
}) {
  const t = useTranslations("Vision.guide");
  const tm = useTranslations("Vision.metrics");
  const [tab, setTab] = useState<"steps" | "movement" | "position">("steps");
  const tabs = (["steps", "movement", "position"] as const).filter((k) => k !== "position" || positionEnabled);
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
      {objective ? (
        <div className="mb-4 rounded-xl border border-brand/40 bg-brand/10 p-3 text-sm" data-testid="stroke-objective">
          <p className="text-xs font-bold uppercase tracking-wider text-petrol">{t("objective")}</p>
          <p className="mt-1">{objective}</p>
        </div>
      ) : null}
      <div role="tablist" className={cn("grid gap-2", tabs.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("rounded-xl px-3 py-3 text-sm font-bold transition", tab === k ? "bg-petrol text-white" : "bg-mist text-ink hover:bg-mist/70")}
          >
            {t(k)}
          </button>
        ))}
      </div>

      {tab === "movement" ? (
        <div className="mt-4 space-y-4" role="tabpanel" data-testid="vision-movement">
          {movement && movement.path.length ? (
            <figure>
              <MovementView movement={movement} skeleton={skeleton} label={t("movementFigure")} />
              <figcaption className="mt-1 text-center text-xs text-muted">{t("movementFigure")}</figcaption>
            </figure>
          ) : (
            <p className="text-sm text-muted">{t("noMovement")}</p>
          )}
          {movement ? (
            <ul className="divide-y divide-ink/10 text-sm">
              {movement.metrics.map((m) => (
                <li key={m.code} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer items-start justify-between gap-2">
                      <span>{tm(`${m.code}.name` as "swing_speed.name")}</span>
                      <b>{m.value === null ? "—" : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(m.value)} ${m.unit}`}</b>
                    </summary>
                    <p className="mt-1 rounded-xl bg-mist p-3">{tm(`${m.code}.explain` as "swing_speed.explain")}</p>
                  </details>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : tab === "steps" ? (
        <ol className="mt-4 space-y-3" role="tabpanel">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-black text-ink">{i + 1}</span>
              <span>
                <span className="block font-semibold">{s.title}</span>
                {s.detail ? <span className="block text-sm text-muted">{s.detail}</span> : null}
                {s.joints ? (
                  <span className="mt-1 block rounded-lg bg-mist px-2 py-1 text-xs">
                    <b>{t("mechanics")}:</b> {s.joints}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="mt-4 space-y-4" role="tabpanel">
          {skeleton ? (
            <figure>
              {skeleton.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- foto privada con enlace temporal
                <img src={skeleton.photoUrl} alt={t("impactPhoto")} className="mx-auto w-full max-w-md rounded-xl" data-testid="impact-photo" />
              ) : (
                <Skeleton2D s={skeleton} label={t("skeleton")} />
              )}
              <figcaption className="mt-1 text-center text-xs text-muted">{skeleton.photoUrl ? t("impactPhoto") : t("skeleton")}</figcaption>
            </figure>
          ) : (
            <p className="text-sm text-muted">{t("noSkeleton")}</p>
          )}
          <ul className="divide-y divide-ink/10">
            {checks.map((c, i) => (
              <li key={i} className="py-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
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
                </div>
                {c.explain && (c.status === "improve" || c.status === "info" || c.status === "not_evaluable") ? (
                  <details className="mt-2 rounded-xl bg-mist p-3" open={c.status === "improve"}>
                    <summary className="cursor-pointer font-semibold text-petrol">{t("howToImprove")}</summary>
                    <p className="mt-1 font-semibold">{c.explain.title}</p>
                    <p className="mt-1 whitespace-pre-line text-ink/90">{c.explain.body}</p>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">{draft ? t("draft") : t("validated")}</p>
        </div>
      )}
    </div>
  );
}

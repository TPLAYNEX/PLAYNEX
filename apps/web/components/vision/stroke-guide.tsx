"use client";

import type { GuideStep, PositionCheck } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Badge, cn } from "@/components/ui";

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

export type Movement = {
  metrics: { code: string; value: number | null; unit: string; kind: string }[];
  /** Trayectoria de la muñeca que golpea (t relativo al impacto) y el esqueleto en el impacto. */
  path: { t: number; x: number; y: number }[];
} | null;

/**
 * Trayectoria de la muñeca (preparación discontinua, impacto y terminación) dibujada sobre la foto
 * del momento del golpe; sin foto, solo la trayectoria.
 */
function MovementView({ movement, skeleton, label }: { movement: NonNullable<Movement>; skeleton: Skeleton; label: string }) {
  const aspect = skeleton?.aspect ?? 16 / 9;
  const line = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x * aspect},${p.y}`).join(" ");
  const before = movement.path.filter((p) => p.t <= 0);
  const after = movement.path.filter((p) => p.t >= 0);
  const hit = movement.path.find((p) => p.t === 0) ?? before.at(-1);
  const sw = 0.008;
  const overlay = (
    <>
      <polyline points={line(before)} fill="none" stroke="#ffffff" strokeWidth={sw} strokeDasharray={`${sw * 3} ${sw * 2}`} strokeLinecap="round" />
      <polyline points={line(after)} fill="none" stroke="#3ddc97" strokeWidth={sw * 1.4} strokeLinecap="round" />
      {hit ? <circle cx={hit.x * aspect} cy={hit.y} r={sw * 2.5} fill="#3ddc97" stroke="#ffffff" strokeWidth={sw / 2} /> : null}
    </>
  );
  if (skeleton?.photoUrl) {
    return (
      <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-xl">
        {/* eslint-disable-next-line @next/next/no-img-element -- foto privada con enlace temporal */}
        <img src={skeleton.photoUrl} alt={label} className="block w-full" />
        <svg viewBox={`0 0 ${aspect} 1`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img" aria-label={label}>
          {overlay}
        </svg>
      </div>
    );
  }
  const xs = movement.path.map((p) => p.x * aspect);
  const ys = movement.path.map((p) => p.y);
  const pad = 0.05;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  return (
    <svg
      viewBox={`${minX} ${minY} ${Math.max(...xs) - minX + pad} ${Math.max(...ys) - minY + pad}`}
      className="mx-auto h-56 w-full max-w-sm rounded-xl bg-black"
      role="img"
      aria-label={label}
    >
      {overlay}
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
            className={cn("rounded-xl px-3 py-3 text-sm font-bold transition", tab === k ? "bg-petrol text-brand-ink" : "bg-mist text-ink hover:bg-mist/70")}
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
          {movement && movement.metrics.some((m) => m.value !== null && m.kind !== "not_evaluable") ? (
            <div data-testid="movement-params">
              <p className="text-sm font-bold">{t("paramsTitle")}</p>
              <ul className="mt-2 divide-y divide-ink/10 text-sm">
                {movement.metrics
                  .filter((m) => m.value !== null && m.kind !== "not_evaluable")
                  .map((m) => (
                    <li key={m.code}>
                      <details className="group">
                        <summary className="flex cursor-pointer list-none items-center gap-2 py-2">
                          <span
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-petrol text-sm font-black text-brand-ink group-open:bg-brand"
                            aria-hidden="true"
                          >
                            <span className="group-open:hidden">+</span>
                            <span className="hidden group-open:inline">−</span>
                          </span>
                          <span className="font-semibold">{tm(`${m.code}.name` as "swing_speed.name")}</span>
                        </summary>
                        <div className="mb-3 ml-8 space-y-1 rounded-xl bg-mist p-3">
                          <p>
                            {t("yourValue")} <b className="text-petrol">{`${nf.format(m.value as number)} ${m.unit}`}</b>
                          </p>
                          <p className="text-xs font-semibold text-petrol">{t(`params.${m.code}` as "params.swing_speed")}</p>
                          <p className="text-ink/85">{tm(`${m.code}.explain` as "swing_speed.explain")}</p>
                        </div>
                      </details>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : tab === "steps" ? (
        <ol className="mt-4 space-y-3" role="tabpanel">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-black text-brand-ink">{i + 1}</span>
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
          {skeleton?.photoUrl ? (
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element -- foto privada con enlace temporal */}
              <img src={skeleton.photoUrl} alt={t("impactPhoto")} className="mx-auto w-full max-w-md rounded-xl" data-testid="impact-photo" />
              <figcaption className="mt-1 text-center text-xs text-muted">{t("impactPhoto")}</figcaption>
            </figure>
          ) : (
            <p className="text-sm text-muted">{t("noPhoto")}</p>
          )}
          <ul className="divide-y divide-ink/10">
            {checks.filter((c) => c.status !== "not_evaluable").map((c, i) => (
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

"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";

type Values = { stroke: string; laterality: "right" | "left" | null; perspectiveDeg: number | null };
type Estimate = {
  ok: true;
  version: "v1" | "v2";
  model: string | null;
  max: number | null;
  probable: number | null;
  tokens: { fixed: number; variable: number; output: number; measured: number } | null;
  reused: { frames: number; metrics: number; pose: boolean; contact: boolean };
  changed: (keyof Values)[];
};
const DEGS = [0, 45, 90, 135, 180];

/**
 * Corregir el golpe, la mano dominante o la perspectiva, o volver a evaluar, SIN volver a subir el
 * vídeo. Disponible en todos los análisis con fotogramas guardados, haya o no aviso de la IA.
 * 1) se calcula gratis qué se reutiliza y cuánto costaría; 2) solo al confirmar se pide la
 * evaluación. El análisis original se conserva tal cual.
 */
export function AnalysisCorrection({ analysisId, strokes, current, suggestedStroke, open: startOpen }: { analysisId: string; strokes: { code: string; name: string }[]; current: Values; suggestedStroke?: string | null; open?: boolean }) {
  const t = useTranslations("Vision.correction");
  const router = useRouter();
  const [v, setV] = useState<Values>({ ...current, stroke: suggestedStroke ?? current.stroke });
  const [est, setEst] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<Values>) => {
    setV((x) => ({ ...x, ...p }));
    setEst(null);
  };
  const name = (code: string) => strokes.find((s) => s.code === code)?.name ?? code;
  const hand = (h: Values["laterality"]) => (h ? t(`hand.${h}`) : t("unset"));
  const deg = (d: number | null) => (d === null ? t("unset") : `${d}°`);

  const call = async (action: "estimate" | "confirm") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/vision/reevaluate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, analysisId, changes: v, confirmed: action === "confirm" }),
      });
      const j = (await res.json()) as (Estimate & { analysisId?: string }) | { ok: false; error: string; newId?: string };
      if (!j.ok) {
        if (j.error === "already_corrected" && j.newId) return router.push(`/vision/analysis/${j.newId}`);
        setError(t(`errors.${j.error}` as "errors.generic"));
        return;
      }
      if (action === "estimate") setEst(j as Estimate);
      else if (j.analysisId) router.push(`/vision/analysis/${j.analysisId}`);
    } catch {
      setError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const sel = "mt-1 w-full rounded-lg border border-ink/15 bg-surface px-2 py-1";
  return (
    <details open={startOpen} className="group rounded-2xl border border-brand/30 bg-surface p-4" data-testid="analysis-correction">
      <summary className="cursor-pointer list-none font-bold text-petrol">{t("title")}</summary>
      <div className="mt-3 space-y-3 text-sm">
        <p className="text-xs text-muted">{t("hint")}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>
            {t("stroke")}
            <select className={sel} value={v.stroke} onChange={(e) => set({ stroke: e.target.value })} disabled={busy}>
              {strokes.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("handLabel")}
            <select className={sel} value={v.laterality ?? ""} onChange={(e) => set({ laterality: e.target.value === "right" || e.target.value === "left" ? e.target.value : null })} disabled={busy}>
              <option value="">{t("unset")}</option>
              <option value="right">{t("hand.right")}</option>
              <option value="left">{t("hand.left")}</option>
            </select>
          </label>
          <label>
            {t("perspective")}
            <select className={sel} value={v.perspectiveDeg ?? ""} onChange={(e) => set({ perspectiveDeg: e.target.value === "" ? null : Number(e.target.value) })} disabled={busy}>
              <option value="">{t("unset")}</option>
              {DEGS.map((d) => (
                <option key={d} value={d}>
                  {d}°
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-xs">{t("now", { stroke: name(current.stroke), hand: hand(current.laterality), deg: deg(current.perspectiveDeg) })}</p>
        {!est ? (
          <button type="button" className={buttonClass.secondary} disabled={busy} onClick={() => call("estimate")} data-testid="correction-estimate">
            {t("estimate")}
          </button>
        ) : (
          <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950" data-testid="correction-confirm-box">
            <p className="font-semibold">{est.changed.length ? t("changes", { list: est.changed.map((k) => t(`field.${k}`)).join(", ") }) : t("noChanges")}</p>
            <p>{t("reused", { frames: est.reused.frames, metrics: est.reused.metrics })}</p>
            <p>{t("redone", { v: est.version.toUpperCase() })}</p>
            {est.max !== null && est.probable !== null ? (
              <p className="font-bold">{t("cost", { max: est.max.toFixed(4), probable: est.probable.toFixed(4), model: est.model ?? "", out: est.tokens?.output ?? 0, measured: est.tokens?.measured ?? 0 })}</p>
            ) : (
              <p className="font-bold">{t("newEvaluation")}</p>
            )}
            <p className="text-xs">{t("independent")}</p>
            <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => call("confirm")} data-testid="correction-confirm">
              {t("confirm")}
            </button>
          </div>
        )}
        {error ? (
          <p className="text-red-700" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </details>
  );
}

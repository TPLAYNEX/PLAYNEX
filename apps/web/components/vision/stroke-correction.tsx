"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";

type Estimate = {
  ok: true;
  version: "v1" | "v2";
  model: string | null;
  max: number | null;
  probable: number | null;
  tokens: { fixed: number; variable: number; output: number; measured: number } | null;
  reused: { frames: number; metrics: number; pose: boolean; contact: boolean };
};

/**
 * Corregir el golpe y repetir la evaluación SIN volver a subir el vídeo. Primero se calcula
 * (gratis) qué se reutiliza y cuánto costaría; la nueva evaluación solo se pide al confirmar.
 * El análisis anterior se conserva tal cual.
 */
export function StrokeCorrection({ analysisId, strokes, suggested }: { analysisId: string; strokes: { code: string; name: string }[]; suggested: string | null }) {
  const t = useTranslations("Vision.strokeCheck.fix");
  const router = useRouter();
  const [stroke, setStroke] = useState(suggested ?? "");
  const [est, setEst] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (action: "estimate" | "confirm") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/vision/correct-stroke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, analysisId, stroke, confirmed: action === "confirm" }),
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

  return (
    <div className="space-y-2 rounded-2xl border border-amber-300 bg-white/70 p-3" data-testid="stroke-correction">
      <p className="text-sm font-bold">{t("title")}</p>
      <label className="block text-sm">
        {t("choose")}
        <select
          className="mt-1 w-full rounded-lg border border-ink/15 bg-surface px-2 py-1"
          value={stroke}
          onChange={(e) => {
            setStroke(e.target.value);
            setEst(null);
          }}
          disabled={busy}
        >
          <option value="">—</option>
          {strokes.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs">{t("reuseHint")}</p>
      {!est ? (
        <button type="button" className={buttonClass.secondary} disabled={busy || !stroke} onClick={() => call("estimate")} data-testid="stroke-correction-estimate">
          {t("estimate")}
        </button>
      ) : (
        <div className="space-y-1 text-sm" data-testid="stroke-correction-confirm-box">
          <p>{t("reused", { frames: est.reused.frames, metrics: est.reused.metrics })}</p>
          <p>{t("redone", { v: est.version.toUpperCase() })}</p>
          {est.max !== null && est.probable !== null ? (
            <p className="font-bold">{t("cost", { max: est.max.toFixed(4), probable: est.probable.toFixed(4), model: est.model ?? "", out: est.tokens?.output ?? 0, measured: est.tokens?.measured ?? 0 })}</p>
          ) : (
            <p className="font-bold">{t("newEvaluation")}</p>
          )}
          <p className="text-xs">{t("independent")}</p>
          <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => call("confirm")} data-testid="stroke-correction-confirm">
            {t("confirm")}
          </button>
        </div>
      )}
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

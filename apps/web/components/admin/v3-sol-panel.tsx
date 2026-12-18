"use client";

import { useLocale, useTranslations } from "next-intl";
import { fmtSeconds, useElapsed } from "@/lib/use-elapsed";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui";

type Status = { enabled?: boolean; superAdmin?: boolean; authorization?: { until: string; maxUsd?: number } | null; error?: string };
/** Máximo por ejecución vigente (0,19 USD); una autorización con menos puede renovarse. */
const RUN_CAP_USD = 0.19;
type RunOut = { error?: string; detail?: string; issues?: string[]; costUsd?: number; excluded?: string[]; result?: { status: string; reason?: string; detail?: string; score?: { status: string; score100: number | null } | null; error?: string | null } };
const tap = "min-h-11 w-full sm:w-auto";

/**
 * Evaluación REAL con Sol (prueba ciega, laboratorio). Bloqueada por defecto en el servidor.
 * Confirmación en dos pasos (sin diálogos del navegador): autorizar (un solo uso) y evaluar (gasto ≤ 0,19 USD por ejecución).
 */
export function V3SolPanel({ analysisId, crops, usable, hasImpact, blockedReason = null }: { analysisId: string; crops: () => { role: string; tObtained: number; adjusted: boolean; dataUrl: string }[]; usable: number; hasImpact: boolean; blockedReason?: string | null }) {
  const t = useTranslations("AdminV3.sol");
  const [st, setSt] = useState<Status | null>(null);
  const [step, setStep] = useState<"idle" | "confirmAuth" | "confirmRun" | "busy">("idle");
  const [out, setOut] = useState<RunOut | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const locale = useLocale();
  const elapsed = useElapsed(evaluating);

  async function refresh() {
    const r = await fetch(`/api/admin/lab/v3-sol?analysisId=${encodeURIComponent(analysisId)}`, { cache: "no-store" });
    setSt((await r.json().catch(() => ({ error: "other" }))) as Status);
  }
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar de análisis
  }, [analysisId]);

  async function authorize() {
    setStep("busy");
    await fetch("/api/admin/lab/v3-authorize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ analysisId, confirmed: true }) });
    await refresh();
    setStep("idle");
  }
  async function run() {
    setStep("busy");
    setEvaluating(true);
    try {
      const r = await fetch("/api/admin/lab/v3-sol", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ analysisId, confirmed: true, crops: crops() }) });
      setOut((await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as RunOut);
    } catch {
      setOut({ error: "network" });
    } finally {
      setEvaluating(false);
    }
    await refresh();
    setStep("idle");
  }

  // Nunca se evalúa con recortes de un vídeo que no corresponde al análisis seleccionado
  const ready = !blockedReason && st?.enabled === true && st.superAdmin === true && !!st.authorization && usable > 0 && hasImpact;
  return (
    <div className="space-y-2 rounded-xl border border-brand/30 p-3" data-testid="v3-sol">
      <h4 className="font-bold">{t("title")}</h4>
      <p className="text-xs text-muted">{t("intro")}</p>
      <p data-testid="v3-sol-state" className={st?.enabled ? "text-emerald-500" : "text-amber-500"}>
        {st === null ? "…" : st.enabled ? t("enabled") : t("disabled")}
      </p>
      <p className="text-xs" data-testid="v3-sol-auth">
        {st?.authorization ? t("authorized", { until: new Date(st.authorization.until).toLocaleString(), max: (st.authorization.maxUsd ?? 0).toFixed(3) }) : t("notAuthorized")}
      </p>
      {!hasImpact && <p className="text-xs text-red-500">{t("needImpact")}</p>}
      {blockedReason && (
        <p className="text-xs text-red-500" data-testid="v3-sol-blocked">
          {blockedReason}
        </p>
      )}

      {st?.superAdmin && (!st.authorization || (st.authorization.maxUsd ?? 0) < RUN_CAP_USD) && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {step === "confirmAuth" ? (
            <>
              <button type="button" className={`${buttonClass.primary} ${tap}`} onClick={authorize} data-testid="v3-sol-auth-confirm">
                {t("authorizeConfirm")}
              </button>
              <button type="button" className={`${buttonClass.secondary} ${tap}`} onClick={() => setStep("idle")}>
                {t("cancel")}
              </button>
            </>
          ) : (
            <button type="button" className={`${buttonClass.secondary} ${tap}`} onClick={() => setStep("confirmAuth")} disabled={step === "busy"} data-testid="v3-sol-auth-btn">
              {st?.authorization ? t("renew") : t("authorize")}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        {step === "confirmRun" ? (
          <>
            <button type="button" className={`${buttonClass.primary} ${tap}`} onClick={run} data-testid="v3-sol-run-confirm">
              {t("runConfirm", { n: usable })}
            </button>
            <button type="button" className={`${buttonClass.secondary} ${tap}`} onClick={() => setStep("idle")}>
              {t("cancel")}
            </button>
          </>
        ) : (
          <button type="button" className={`${buttonClass.primary} ${tap}`} onClick={() => setStep("confirmRun")} disabled={!ready || step === "busy"} data-testid="v3-sol-run-btn">
            {step === "busy" ? t("working") : t("run")}
          </button>
          {elapsed !== null && (
            <p className="text-xs text-muted" data-testid="v3-sol-elapsed" aria-live="polite">
              {t(evaluating ? "elapsedRunning" : "elapsedDone", { s: fmtSeconds(elapsed, locale) })}
            </p>
          )}
        )}
      </div>

      {out && (
        <div className="text-xs [overflow-wrap:anywhere]" data-testid="v3-sol-result">
          {out.error ? (
            <p className="text-red-500">
              {t("error")}: {out.error}
              {out.detail ? ` · ${out.detail}` : ""}
              {out.issues?.length ? ` · ${out.issues.join("; ")}` : ""}
            </p>
          ) : (
            <>
              <p className="font-semibold">{t("done", { cost: (out.costUsd ?? 0).toFixed(4), status: out.result?.status ?? "?" })}</p>
              {out.result?.score && <p>{t("score", { score: out.result.score.score100 ?? "—", status: out.result.score.status })}</p>}
              {!!out.excluded?.length && <p className="text-muted">{t("excluded", { list: out.excluded.join(", ") })}</p>}
              {(out.result?.detail || out.result?.error) && <p className="text-muted">{out.result?.detail ?? out.result?.error}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

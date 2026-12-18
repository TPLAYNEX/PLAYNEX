"use client";

import { diagnoseCrops, withTimeout, type CropDiagnosis, type CropPlan } from "@playnex/core";
import { useLocale, useTranslations } from "next-intl";
import { fmtSeconds, useElapsed } from "@/lib/use-elapsed";
import { useEffect, useRef, useState } from "react";
import { buttonClass, Card } from "@/components/ui";
import { EXTRACT_LIMITS, extractCrops, isCancelled, timeoutStep, type Correspondence, type Progress } from "@/lib/v3-extract-browser";
import { V3SolPanel } from "./v3-sol-panel";

type Api = { plan?: CropPlan; original?: { available: boolean; fromSource?: boolean; reason?: string }; url?: string | null; impactUrl?: string | null; error?: string };
type Preview = { role: string; src: string; w: number; h: number };
type Source = { kind: "stored" } | { kind: "local"; file: File };
const tap = "min-h-11 w-full sm:w-auto";

/**
 * Extrae en el NAVEGADOR los recortes reales (jugador e impacto) del vídeo original a resolución
 * nativa: nada se sube ni se guarda, no hay IA ni gasto. Si no hay original guardado, permite elegir
 * el archivo local (no se sube) y comprueba que corresponde al análisis (dimensiones, duración e imagen
 * del impacto guardada); si no corresponde, no se puede evaluar. Con límites, progreso, cancelar y reintentar.
 */
export function V3Crops({ analysisId }: { analysisId: string }) {
  const t = useTranslations("AdminV3.crops");
  const [api, setApi] = useState<Api | null>(null);
  const [busy, setBusy] = useState(false);
  const locale = useLocale();
  const elapsed = useElapsed(busy);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [corr, setCorr] = useState<Correspondence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diag, setDiag] = useState<CropDiagnosis | null>(null);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const urls = useRef<string[]>([]);
  const dataUrls = useRef(new Map<string, string>());
  const abort = useRef<AbortController | null>(null);
  const lastSource = useRef<Source | null>(null);

  const release = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
  };
  useEffect(
    () => () => {
      abort.current?.abort();
      release();
    },
    [],
  );

  async function loadPlan(wantUrl: boolean, signal: AbortSignal): Promise<Api> {
    const r = await fetch("/api/admin/lab/v3-video", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ analysisId, wantUrl }), signal });
    return (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as Api;
  }

  async function run(source: Source) {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    lastSource.current = source;
    setBusy(true);
    setError(null);
    setCorr(null);
    setDiag(null);
    setProgress(null);
    release();
    setPreviews([]);
    dataUrls.current.clear();
    let objectUrl: string | null = null;
    try {
      if (source.kind === "local" && source.file.size > EXTRACT_LIMITS.maxLocalBytes) throw new Error("too_big");
      // Plan y enlaces temporales siempre nuevos (el enlace firmado dura 2 min)
      const r = await withTimeout(loadPlan(source.kind === "stored", ac.signal), 30_000, "preparar", ac.signal);
      setApi(r);
      if (!r.plan || (source.kind === "stored" && !r.url)) return;
      if (source.kind === "local") objectUrl = URL.createObjectURL(source.file);
      const out = await extractCrops({ src: source.kind === "stored" ? r.url! : objectUrl!, remote: source.kind === "stored", plan: r.plan, impactUrl: r.impactUrl ?? null, signal: ac.signal, onProgress: setProgress });
      setCorr(out.correspondence);
      if (!out.correspondence.ok) return;
      const shots: Preview[] = out.shots.map((s) => {
        const u = URL.createObjectURL(s.blob);
        urls.current.push(u);
        dataUrls.current.set(s.role, s.dataUrl);
        return { role: s.role, src: u, w: s.w, h: s.h };
      });
      setPreviews(shots);
      setDiag(diagnoseCrops(r.plan, out.got));
    } catch (e) {
      const step = timeoutStep(e);
      setError(isCancelled(e) || (e as Error).name === "AbortError" ? t("cancelled") : (e as Error).message === "too_big" ? t("tooBig") : step ? t("timeout", { step }) : (e as Error).name === "SecurityError" ? t("cors") : t("videoError"));
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (abort.current === ac) abort.current = null;
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3 p-4 text-sm sm:p-6 [overflow-wrap:anywhere]" data-testid="v3-crops">
      <h3 className="text-base font-bold">{t("title")}</h3>
      <p className="text-muted">{t("intro")}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" className={`${buttonClass.primary} ${tap}`} onClick={() => run({ kind: "stored" })} disabled={busy} data-testid="v3-crops-stored">
          {busy ? t("working") : t("fromStored")}
        </button>
        <label className={`${buttonClass.secondary} ${tap} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
          {t("fromLocal")}
          <input
            type="file"
            accept="video/*"
            className="sr-only"
            data-testid="v3-crops-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void run({ kind: "local", file: f });
            }}
            disabled={busy}
          />
        </label>
        {busy && (
          <button type="button" className={`${buttonClass.secondary} ${tap}`} onClick={() => abort.current?.abort()} data-testid="v3-crops-cancel">
            {t("cancel")}
          </button>
        )}
        {!busy && error && lastSource.current && (
          <button type="button" className={`${buttonClass.secondary} ${tap}`} onClick={() => run(lastSource.current!)} data-testid="v3-crops-retry">
            {t("retry")}
          </button>
        )}
      </div>
      {busy && progress && (
        <p className="text-xs" data-testid="v3-crops-progress" aria-live="polite">
          {t(`progress.${progress.phase}`, { done: progress.done, total: progress.total })}
        </p>
      )}
      {elapsed !== null && (
        <p className="text-xs text-muted" data-testid="v3-crops-elapsed">
          {t(busy ? "elapsedRunning" : "elapsedDone", { s: fmtSeconds(elapsed, locale) })}
        </p>
      )}
      <p className="text-xs text-muted">{t("privacy")}</p>

      {api?.error && <p className="font-semibold text-red-500">{t(`errors.${["forbidden", "not_found", "no_contact", "invalid"].includes(api.error) ? api.error : "other"}`)}</p>}
      {api?.original && !api.original.available && <p className="text-amber-500" data-testid="v3-crops-no-original">{t(`noOriginal.${api.original.reason === "no_consent" ? "no_consent" : "no_original"}`)}</p>}
      {api?.original?.fromSource && <p className="text-muted">{t("fromSource")}</p>}
      {corr && !corr.ok && (
        <div className="text-red-500" data-testid="v3-crops-mismatch">
          <p className="font-semibold">{t("mismatch")}</p>
          <p>{corr.reason}</p>
          <p className="text-xs">{t("mismatchWhy")}</p>
        </div>
      )}
      {corr?.ok && (
        <p className="text-xs text-emerald-600" data-testid="v3-crops-match">
          {t(corr.source === "stored" ? "matchStored" : "matchLocal")}: {corr.reason}
        </p>
      )}
      {error && (
        <p className="font-semibold text-red-500" data-testid="v3-crops-error">
          {error}
        </p>
      )}

      {diag && api?.plan && (
        <div className="space-y-2" data-testid="v3-crops-diag">
          <p className="font-bold" data-testid="v3-crops-summary">
            {t("summary", { usable: diag.usable, total: api.plan.targets.length, w: api.plan.video.w, h: api.plan.video.h, ms: diag.totalMs })}
          </p>
          <p className="text-muted">{t("tokens", { sheets: diag.tokens.sheets, crops: diag.tokens.crops, total: diag.tokens.total })}</p>
          <p className="text-muted">{diag.estimate.ok ? t("estimate", { worst: diag.estimate.worstUsd.toFixed(3), expected: diag.estimate.expectedUsd.toFixed(3) }) : t("estimateBlocked")}</p>
          {api.plan.missing.length > 0 && <p className="text-muted">{t("missing", { list: api.plan.missing.join("; ") })}</p>}
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {diag.crops.map((c) => (
              <li key={c.role} className="rounded-lg border border-brand/20 p-1 text-xs" data-testid="v3-crop" data-usable={c.usable} data-size={`${c.w}x${c.h}`} data-planned={`${c.plannedW}x${c.plannedH}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- recorte local (blob), no optimizable */}
                {previews.find((p) => p.role === c.role) && <img src={previews.find((p) => p.role === c.role)!.src} alt={c.role} className="h-auto w-full rounded" />}
                <p className="font-semibold">{c.role}</p>
                <p>
                  {c.w}×{c.h} · {c.tokens} tok
                </p>
                <p data-testid="v3-crop-time" data-obtained={c.tObtained ?? ""}>
                  {t("time", { req: c.tRequested.toFixed(3), got: c.tObtained === null ? "?" : c.tObtained.toFixed(3) })}
                  {c.dtMs !== null ? ` (Δ ${c.dtMs} ms)` : ""}
                  {c.usable && c.adjusted ? ` · ${t("adjusted")}` : ""}
                </p>
                <p className={c.usable ? "text-emerald-500" : "text-red-500"}>{c.usable ? t("usable") : c.issue}</p>
              </li>
            ))}
          </ul>
          <V3SolPanel analysisId={analysisId} blockedReason={corr?.ok ? null : t("mismatch")} crops={() => diag.crops.filter((c) => c.usable && dataUrls.current.has(c.role)).map((c) => ({ role: c.role, tObtained: c.tObtained!, adjusted: c.adjusted === true, dataUrl: dataUrls.current.get(c.role)! }))} usable={diag.usable} hasImpact={diag.crops.some((c) => c.role === "impacto" && c.usable)} />
        </div>
      )}
    </Card>
  );
}

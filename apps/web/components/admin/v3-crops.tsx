"use client";

import { diagnoseCrops, matchesStored, type CropDiagnosis, type CropPlan, type Extracted } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { buttonClass, Card } from "@/components/ui";

type Api = { plan?: CropPlan; original?: { available: boolean; fromSource?: boolean; reason?: string }; url?: string | null; error?: string };
type Preview = { role: string; src: string; w: number; h: number };
const tap = "min-h-11 w-full sm:w-auto";

/**
 * Extrae en el NAVEGADOR los recortes reales (jugador e impacto) del vídeo original a resolución
 * nativa: nada se sube ni se guarda, no hay IA ni gasto. Si no hay original guardado, permite elegir
 * el archivo local (no se sube) y comprueba que corresponde al análisis.
 */
export function V3Crops({ analysisId }: { analysisId: string }) {
  const t = useTranslations("AdminV3.crops");
  const [api, setApi] = useState<Api | null>(null);
  const [busy, setBusy] = useState(false);
  const [mismatch, setMismatch] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diag, setDiag] = useState<CropDiagnosis | null>(null);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const urls = useRef<string[]>([]);

  const release = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
  };
  useEffect(() => release, []);

  async function loadPlan(wantUrl: boolean): Promise<Api> {
    const r = await fetch("/api/admin/lab/v3-video", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ analysisId, wantUrl }) });
    return (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as Api;
  }

  async function extract(src: string, plan: CropPlan, remote: boolean) {
    setError(null);
    setMismatch(null);
    setDiag(null);
    release();
    setPreviews([]);
    const v = document.createElement("video");
    if (remote) v.crossOrigin = "anonymous";
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    // En el documento (invisible): algunos navegadores solo informan del fotograma presentado si el vídeo se pinta
    v.setAttribute("aria-hidden", "true");
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    document.body.appendChild(v);
    v.src = src;
    try {
      await new Promise<void>((res, rej) => {
        v.onloadeddata = () => res();
        v.onerror = () => rej(new Error("video"));
      });
      const check = matchesStored(plan.video, { w: v.videoWidth, h: v.videoHeight, duration: v.duration });
      if (!check.ok) return setMismatch(check.issues);
      const frameTime = () =>
        new Promise<number | null>((res) => {
          const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, m: { mediaTime: number }) => void) => number }).requestVideoFrameCallback;
          if (!rvfc) return res(null);
          const timer = setTimeout(() => res(null), 1500);
          rvfc.call(v, (_n, m) => {
            clearTimeout(timer);
            res(m.mediaTime);
          });
        });
      const seek = (s: number) =>
        new Promise<void>((res) => {
          const done = () => {
            v.removeEventListener("seeked", done);
            res();
          };
          v.addEventListener("seeked", done);
          v.currentTime = s;
        });
      const got: Extracted[] = [];
      const shots: Preview[] = [];
      for (const tg of plan.targets) {
        const t0 = performance.now();
        // Centro del fotograma más cercano: evita caer en el fotograma vecino
        const idx = Math.round(tg.tAbs * plan.fps);
        const when = frameTime();
        await seek(Math.min(v.duration - 0.001, Math.max(0, (idx + 0.5) / plan.fps)));
        const tObtained = await when;
        const c = document.createElement("canvas");
        c.width = tg.outW;
        c.height = tg.outH;
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        // Solo se recorta (y, si hace falta, se REDUCE); nunca se amplía: outW/outH ≤ caja original
        ctx.drawImage(v, tg.box.x, tg.box.y, tg.box.w, tg.box.h, 0, 0, tg.outW, tg.outH);
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.92));
        if (!blob) throw new Error("pixels");
        const u = URL.createObjectURL(blob);
        urls.current.push(u);
        shots.push({ role: tg.role, src: u, w: c.width, h: c.height });
        got.push({ role: tg.role, tRequested: tg.tAbs, tObtained, w: c.width, h: c.height, ms: Math.round(performance.now() - t0) });
      }
      setPreviews(shots);
      setDiag(diagnoseCrops(plan, got));
    } catch (e) {
      setError((e as Error).name === "SecurityError" || (e as Error).message === "pixels" ? t("cors") : t("videoError"));
    } finally {
      v.removeAttribute("src");
      v.load();
      v.remove();
    }
  }

  async function fromStored() {
    setBusy(true);
    const r = await loadPlan(true);
    setApi(r);
    if (r.plan && r.url) await extract(r.url, r.plan, true);
    setBusy(false);
  }
  async function fromLocal(file: File) {
    setBusy(true);
    const r = api?.plan ? api : await loadPlan(false);
    setApi(r);
    if (r.plan) {
      const u = URL.createObjectURL(file);
      try {
        await extract(u, r.plan, false);
      } finally {
        URL.revokeObjectURL(u);
      }
    }
    setBusy(false);
  }

  return (
    <Card className="space-y-3 p-4 text-sm sm:p-6 [overflow-wrap:anywhere]" data-testid="v3-crops">
      <h3 className="text-base font-bold">{t("title")}</h3>
      <p className="text-muted">{t("intro")}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" className={`${buttonClass.primary} ${tap}`} onClick={fromStored} disabled={busy} data-testid="v3-crops-stored">
          {busy ? t("working") : t("fromStored")}
        </button>
        <label className={`${buttonClass.secondary} ${tap} cursor-pointer`}>
          {t("fromLocal")}
          <input type="file" accept="video/*" className="sr-only" data-testid="v3-crops-file" onChange={(e) => e.target.files?.[0] && fromLocal(e.target.files[0])} disabled={busy} />
        </label>
      </div>
      <p className="text-xs text-muted">{t("privacy")}</p>

      {api?.error && <p className="font-semibold text-red-500">{t(`errors.${["forbidden", "not_found", "no_contact", "invalid"].includes(api.error) ? api.error : "other"}`)}</p>}
      {api?.original && !api.original.available && <p className="text-amber-500" data-testid="v3-crops-no-original">{t(`noOriginal.${api.original.reason === "no_consent" ? "no_consent" : "no_original"}`)}</p>}
      {api?.original?.fromSource && <p className="text-muted">{t("fromSource")}</p>}
      {mismatch && (
        <div className="text-red-500" data-testid="v3-crops-mismatch">
          <p className="font-semibold">{t("mismatch")}</p>
          <ul className="list-disc pl-5">
            {mismatch.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="font-semibold text-red-500">{error}</p>}

      {diag && api?.plan && (
        <div className="space-y-2" data-testid="v3-crops-diag">
          <p className="font-bold" data-testid="v3-crops-summary">
            {t("summary", { usable: diag.usable, total: api.plan.targets.length, w: api.plan.video.w, h: api.plan.video.h, ms: diag.totalMs })}
          </p>
          <p className="text-muted">{t("tokens", { sheets: diag.tokens.sheets, crops: diag.tokens.crops, total: diag.tokens.total })}</p>
          <p className="text-muted">{diag.estimate.ok ? t("estimate", { worst: diag.estimate.worstUsd.toFixed(3), expected: diag.estimate.expectedUsd.toFixed(3) }) : t("estimateBlocked")}</p>
          {api.plan.missing.length > 0 && <p className="text-muted">{t("missing", { list: api.plan.missing.join("; ") })}</p>}
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {diag.crops.map((c, i) => (
              <li key={c.role} className="rounded-lg border border-brand/20 p-1 text-xs" data-testid="v3-crop" data-usable={c.usable} data-size={`${c.w}x${c.h}`} data-planned={`${c.plannedW}x${c.plannedH}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- recorte local (blob), no optimizable */}
                {previews[i] && <img src={previews[i]!.src} alt={c.role} className="h-auto w-full rounded" />}
                <p className="font-semibold">{c.role}</p>
                <p>
                  {c.w}×{c.h} · {c.tokens} tok
                </p>
                <p>
                  {t("time", { req: c.tRequested.toFixed(3), got: c.tObtained === null ? "?" : c.tObtained.toFixed(3) })}
                  {c.dtMs !== null ? ` (Δ ${c.dtMs} ms)` : ""}
                </p>
                <p className={c.usable ? "text-emerald-500" : "text-red-500"}>{c.usable ? t("usable") : c.issue}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

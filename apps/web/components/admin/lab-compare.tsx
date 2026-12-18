"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";
import { extractFrames, type Cfg, type Estimate, type Img } from "./lab-runner";

/**
 * FASE 3 · Comparación de configuraciones A-D con EXACTAMENTE la misma entrada (fotogramas,
 * mediciones y metodología). Primero calcula el coste (gratis); solo ejecuta tras confirmar.
 * Las pruebas van UNA A UNA para que las repeticiones aprovechen la caché y los tiempos no se
 * mezclen. El presupuesto lo comprueba el servidor en cada prueba.
 */
type Key = "A" | "B" | "C" | "D";
const KEYS: Key[] = ["A", "B", "C", "D"];
const CONFIGS: Record<Key, Pick<Cfg, "version" | "prompt" | "model" | "variant" | "effort">> = {
  A: { version: "v2", prompt: "v2", model: "gpt-6.3-astra", variant: "full", effort: "high" },
  B: { version: "v2", prompt: "v2", model: "gpt-6.3-astra", variant: "essential", effort: "high" },
  C: { version: "v2", prompt: "v2", model: "gpt-6.3-astra", variant: "essential", effort: "medium" },
  D: { version: "v2", prompt: "v2", model: "gpt-6.2-sol", variant: "essential", effort: "high" },
};
const usd = (n: number) => `${n.toFixed(4)} USD`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function LabCompare({ analysisId, videoUrl, contactT, models, framesets, hasReference }: { analysisId: string; videoUrl: string | null; contactT: number | null; models: string[]; framesets: { id: string; label: string }[]; hasReference: boolean }) {
  const t = useTranslations("AdminLab.cmp");
  const router = useRouter();
  // A ya tiene un resultado V2 completo: por defecto se reutiliza (0 repeticiones nuevas)
  const [reps, setReps] = useState<Record<Key, number>>({ A: hasReference ? 0 : 1, B: 2, C: 2, D: 2 });
  const [frames, setFrames] = useState<string>(framesets[0] ? `fs:${framesets[0].id}` : "new");
  const [images, setImages] = useState<Img[] | null>(null);
  const [est, setEst] = useState<Record<Key, Estimate> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const base = (k: Key, fs: string | null): Cfg => ({
    ...CONFIGS[k],
    source: fs ? "frameset" : "video",
    frameset: fs,
    frames: 24,
    resolution: 280,
    grouping: "sheets",
    repetitions: 1,
    maxUsd: 2,
  });
  const chosen = KEYS.filter((k) => reps[k] > 0);
  const totalMax = est ? chosen.reduce((a, k) => a + (est[k]?.cold ?? est[k]?.estimate ?? 0) * reps[k], 0) : 0;
  const totalProb = est ? chosen.reduce((a, k) => a + (est[k] ? (est[k].cold ?? 0) + (est[k].warm ?? 0) * (reps[k] - 1) : 0), 0) : 0;
  const remaining = est ? Object.values(est)[0]?.budget.remaining ?? 0 : 0;

  const estimate = async () => {
    setBusy(true);
    setMsg(null);
    setEst(null);
    try {
      let imgs: Img[] = [];
      const fs = frames.startsWith("fs:") ? frames.slice(3) : null;
      if (!fs) {
        if (!videoUrl || contactT === null) throw new Error(t("noVideo"));
        const out = await extractFrames(videoUrl, contactT, base("B", null), (n) => setMsg(t("extracting", { n })));
        imgs = out.images;
        setImages(imgs);
      }
      const all: Partial<Record<Key, Estimate>> = {};
      for (const k of KEYS) {
        const res = await fetch("/api/admin/lab", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "estimate", analysisId, config: base(k, fs), sizes: imgs.map((i) => ({ w: i.w, h: i.h })) }) });
        const j = (await res.json()) as Estimate & { error?: string };
        if (!res.ok) throw new Error(j.error ?? "error");
        all[k] = j;
      }
      setEst(all as Record<Key, Estimate>);
      setMsg(null);
    } catch (e) {
      setMsg(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const poll = async (ids: string[]) => {
    let pending = [...ids];
    const started = Date.now();
    while (pending.length && Date.now() - started < 10 * 60 * 1000) {
      await new Promise((r) => setTimeout(r, 4000));
      const next: string[] = [];
      for (const id of pending) {
        const r = await fetch(`/api/admin/lab?id=${id}`, { cache: "no-store" }).catch(() => null);
        const s = (await r?.json().catch(() => null)) as { status?: string } | null;
        if (!s || s.status === "running" || s.status === "finishing") next.push(id);
      }
      pending = next;
    }
  };

  const run = async () => {
    if (!est) return;
    setBusy(true);
    let fs = frames.startsWith("fs:") ? frames.slice(3) : null;
    // Orden: B, C, D y A (las repeticiones seguidas aprovechan la caché)
    const queue = (["B", "C", "D", "A"] as Key[]).flatMap((k) => Array.from({ length: reps[k] }, (_, i) => ({ k, i })));
    let n = 0;
    for (const item of queue) {
      n++;
      setMsg(t("progress", { n, total: queue.length, k: item.k, rep: item.i + 1 }));
      const cfg = { ...base(item.k, fs), maxUsd: Math.min(2, Math.ceil(((est[item.k].cold ?? est[item.k].estimate) * 1.2 + 0.01) * 100) / 100) };
      const res = await fetch("/api/admin/lab", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "run", confirmed: true, analysisId, config: cfg, images: fs ? undefined : images, idempotencyKey: uid() }),
      });
      const j = (await res.json()) as { ids?: string[]; frameset?: string | null; error?: string };
      if (!res.ok || !j.ids?.length) {
        setMsg(t("stopped", { k: item.k, error: j.error ?? "generic" }));
        setBusy(false);
        router.refresh();
        return;
      }
      fs = j.frameset ?? fs; // a partir de la primera, los MISMOS fotogramas guardados
      await poll(j.ids);
      router.refresh();
    }
    setBusy(false);
    setEst(null);
    setMsg(t("done"));
  };

  return (
    <div className="space-y-3" data-testid="lab-compare">
      <p className="text-xs text-muted">{t("hint")}</p>
      <label className="block text-sm">
        {t("frames")}
        <select className="mt-1 w-full rounded-lg border border-ink/15 bg-surface px-2 py-1 text-sm" value={frames} onChange={(e) => { setFrames(e.target.value); setEst(null); }}>
          {framesets.map((f) => (
            <option key={f.id} value={`fs:${f.id}`}>
              {t("framesSaved", { label: f.label })}
            </option>
          ))}
          <option value="new" disabled={!videoUrl}>
            {t("framesNew")}
          </option>
        </select>
      </label>
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-ink/10">
            <th className="p-1">{t("config")}</th>
            <th className="p-1">{t("reps")}</th>
            <th className="p-1">{t("perRun")}</th>
            <th className="p-1">{t("tokens")}</th>
            <th className="p-1">{t("max")}</th>
            <th className="p-1">{t("probable")}</th>
          </tr>
        </thead>
        <tbody>
          {KEYS.map((k) => {
            const e = est?.[k];
            const missing = !models.includes(CONFIGS[k].model);
            return (
              <tr key={k} className="border-b border-ink/5 align-top">
                <td className="p-1">
                  <b>{k}.</b> {t(`label.${k}`)}
                  {k === "A" && hasReference ? <span className="block text-muted">{t("reference")}</span> : null}
                  {missing ? <span className="block text-amber-700">{t("modelMissing", { m: CONFIGS[k].model })}</span> : null}
                </td>
                <td className="p-1">
                  <select className="rounded border border-ink/15 bg-surface px-1" value={reps[k]} onChange={(ev) => { setReps((r) => ({ ...r, [k]: Number(ev.target.value) })); }} disabled={busy}>
                    {[0, 1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-1">
                  {e ? t("coldWarm", { cold: usd(e.cold ?? e.estimate), warm: usd(e.warm ?? e.estimate) }) : "—"}
                  {e?.reservation && !e.reservation.ok ? <span className="block font-bold text-red-700">{t("blocked")}</span> : null}
                </td>
                <td className="p-1">{e ? t("tok", { fixed: e.fixedTok ?? 0, variable: e.variableTok ?? 0, out: e.outTok, m: e.outMeasured ? t("measured") : t("assumed") }) : "—"}</td>
                <td className="p-1 tabular-nums">{e ? usd((e.cold ?? e.estimate) * reps[k]) : "—"}</td>
                <td className="p-1 tabular-nums">{e && reps[k] ? usd((e.cold ?? 0) + (e.warm ?? 0) * (reps[k] - 1)) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" onClick={estimate} disabled={busy || !chosen.length} className={buttonClass.secondary} data-testid="cmp-estimate">
        {t("estimate")}
      </button>
      {est ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="cmp-estimate-box">
          <p className="font-bold">{t("total", { max: usd(totalMax), prob: usd(totalProb), n: chosen.reduce((a, k) => a + reps[k], 0) })}</p>
          <p>{t("remaining", { v: usd(remaining) })}</p>
          {totalMax > remaining ? (
            <p className="font-bold text-red-700">{t("over")}</p>
          ) : (
            <button type="button" onClick={run} disabled={busy} className={`${buttonClass.primary} mt-2`} data-testid="cmp-confirm">
              {t("confirm", { n: chosen.reduce((a, k) => a + reps[k], 0), max: usd(totalMax) })}
            </button>
          )}
        </div>
      ) : null}
      {msg ? (
        <p className="text-sm" role="status">
          {msg}
        </p>
      ) : null}
    </div>
  );
}

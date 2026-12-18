"use client";

import { planFrames } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";
import { Markdown } from "@/components/vision/markdown";

export type Cfg = { source: "stored" | "video" | "frameset"; frameset: string | null; frames: number; resolution: number; grouping: "sheets" | "single" | "mixed"; version: "v1" | "v2"; variant: "full" | "essential"; effort: "high" | "medium"; prompt: string; model: string; repetitions: number; maxUsd: number };
export type Img = { data: string; label: string; w: number; h: number };
export type ReservationView = { ok: true; worstUsd: number; expectedUsd: number; capUsd: number; calls: { maxOutput: number }[] } | { ok: false; reason: string; worstUsd: number | null; minimumWorstUsd: number | null; capUsd: number };
export type Estimate = { reservation?: ReservationView; estimate: number; probable?: number; perRun?: number; cold?: number; warm?: number; inTok: number; fixedTok?: number; variableTok?: number; outTok: number; outMeasured?: number; priceKnown?: boolean; budget: { limit: number; spent: number; reserved: number; remaining: number }; images?: number };

const PRESETS: Record<"A" | "B" | "C", Partial<Cfg>> = {
  A: { source: "video", frames: 24, resolution: 280, grouping: "sheets" },
  B: { source: "video", frames: 24, resolution: 512, grouping: "single" },
  C: { source: "video", frames: 24, resolution: 280, grouping: "mixed" },
};
const CHATS = [
  { kind: "chat_analysis" as const, q: "¿Por qué he obtenido esta puntuación en el impacto?" },
  { kind: "chat_analysis" as const, q: "¿Qué tengo que mejorar para ejecutar una volea cortada de ataque más efectiva?" },
  { kind: "chat_general" as const, q: "¿Qué diferencias biomecánicas existen entre una volea cortada de ataque, una volea plana de ataque y una volea de bloqueo?" },
];
const usd = (n: number) => `${n.toFixed(4)} USD`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Fotogramas ORIGINALES del vídeo para la prueba: mismo plan que la web (16-24, más densos en el
 * impacto), al ancho pedido pero NUNCA mayor que el original, sin repetidos, con su etiqueta.
 */
export async function extractFrames(videoUrl: string, contactT: number, cfg: Cfg, onProgress: (n: number) => void): Promise<{ images: Img[]; native: { w: number; h: number }; duplicates: number }> {
  const v = document.createElement("video");
  v.crossOrigin = "anonymous";
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = videoUrl;
  await new Promise<void>((res, rej) => {
    v.onloadeddata = () => res();
    v.onerror = () => rej(new Error("video"));
  });
  const seek = (t: number) =>
    new Promise<void>((res) => {
      const done = () => {
        v.removeEventListener("seeked", done);
        res();
      };
      v.addEventListener("seeked", done);
      v.currentTime = t;
    });
  const plan = planFrames({ duration: v.duration, fps: 30, impactT: contactT, max: cfg.frames });
  const native = { w: v.videoWidth, h: v.videoHeight };
  const near = new Set([...plan.frames].sort((a, b) => Math.abs(a.rel) - Math.abs(b.rel)).slice(0, 8).map((f) => f.index));
  const cells: { canvas: HTMLCanvasElement; label: string; impact: boolean; big: boolean }[] = [];
  let prev = "";
  let duplicates = 0;
  for (const [k, f] of plan.frames.entries()) {
    await seek(Math.min(v.duration - 0.001, (f.index + 0.5) / 30));
    const big = cfg.grouping === "mixed" && near.has(f.index);
    const width = Math.min(big ? 512 : cfg.resolution, native.w);
    const height = Math.round((width * native.h) / native.w);
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(v, 0, 0, width, height);
    const tiny = document.createElement("canvas");
    tiny.width = 16;
    tiny.height = 9;
    const t = tiny.getContext("2d")!;
    t.drawImage(c, 0, 0, 16, 9);
    const d = t.getImageData(0, 0, 16, 9).data;
    let sig = "";
    for (let i = 0; i < d.length; i += 4) sig += ((d[i]! + d[i + 1]! + d[i + 2]!) >> 4).toString(36);
    onProgress(k + 1);
    if (sig === prev && !f.impact) {
      duplicates++;
      continue;
    }
    prev = sig;
    // Etiqueta como en la web
    const fs = Math.max(13, Math.round((13 * width) / 280));
    ctx.font = `bold ${fs}px sans-serif`;
    const tw = ctx.measureText(f.label).width + 10;
    if (f.impact) {
      ctx.strokeStyle = "#3EF0B0";
      ctx.lineWidth = Math.max(4, Math.round((4 * width) / 280));
      ctx.strokeRect(2, 2, width - 4, height - 4);
    }
    ctx.fillStyle = f.impact ? "#3EF0B0" : "rgba(0,0,0,0.7)";
    ctx.fillRect(4, 4, tw, fs + 6);
    ctx.fillStyle = f.impact ? "#0a1f24" : "#ffffff";
    ctx.fillText(f.label, 9, 4 + fs);
    cells.push({ canvas: c, label: f.label, impact: f.impact, big });
  }
  const toImg = async (c: HTMLCanvasElement, label: string, q: number): Promise<Img> => {
    const blob = await new Promise<Blob | null>((r) => c.toBlob((b) => r(b), "image/jpeg", q));
    const buf = new Uint8Array(await blob!.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { data: btoa(bin), label, w: c.width, h: c.height };
  };
  const images: Img[] = [];
  const grouped = cells.filter((c) => cfg.grouping === "sheets" || (cfg.grouping === "mixed" && !c.big));
  for (let s = 0; s < grouped.length; s += 12) {
    const part = grouped.slice(s, s + 12);
    const cw = part[0]!.canvas.width;
    const ch = part[0]!.canvas.height;
    const sheet = document.createElement("canvas");
    sheet.width = cw * 4;
    sheet.height = ch * Math.min(3, Math.ceil(part.length / 4));
    const sc = sheet.getContext("2d")!;
    sc.fillStyle = "#0a1f24";
    sc.fillRect(0, 0, sheet.width, sheet.height);
    part.forEach((p, k) => sc.drawImage(p.canvas, (k % 4) * cw, Math.floor(k / 4) * ch));
    images.push(await toImg(sheet, `hoja ${images.length + 1}`, 0.72));
  }
  for (const c of cells.filter((x) => cfg.grouping === "single" || (cfg.grouping === "mixed" && x.big))) images.push(await toImg(c.canvas, c.label, 0.8));
  return { images, native, duplicates };
}

export function LabRunner({ analysisId, videoUrl, contactT, models, prompts, defaults, framesets }: { analysisId: string; videoUrl: string | null; contactT: number | null; models: string[]; prompts: { value: string; label: string }[]; defaults: { model: string }; framesets: { id: string; label: string }[] }) {
  const t = useTranslations("AdminLab");
  const router = useRouter();
  const [cfg, setCfg] = useState<Cfg>({ source: videoUrl ? "video" : "stored", frameset: null, frames: 24, resolution: 280, grouping: "sheets", version: "v2", variant: "full", effort: "high", prompt: "v2", model: defaults.model, repetitions: 1, maxUsd: 0.6 });
  const [images, setImages] = useState<Img[] | null>(null);
  const [prep, setPrep] = useState<string | null>(null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [chat, setChat] = useState<Record<number, { est?: Estimate; answer?: string; info?: string }>>({});
  const set = (p: Partial<Cfg>) => {
    setCfg((c) => ({ ...c, ...p }));
    setEst(null);
    setImages(null);
  };

  const prepare = async () => {
    setBusy("prepare");
    setMsg(null);
    try {
      let imgs: Img[] = [];
      if (cfg.source === "video") {
        if (!videoUrl || contactT === null) throw new Error(t("noVideo"));
        const out = await extractFrames(videoUrl, contactT, cfg, (n) => setPrep(t("extracting", { n })));
        imgs = out.images;
        setPrep(t("prepared", { images: imgs.length, frames: cfg.frames - out.duplicates, dup: out.duplicates, w: out.native.w, h: out.native.h, sizes: [...new Set(imgs.map((i) => `${i.w}×${i.h}`))].join(", ") }));
      } else setPrep(t(cfg.source === "frameset" ? "framesetPrepared" : "storedPrepared"));
      setImages(imgs);
      const res = await fetch("/api/admin/lab", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "estimate", analysisId, config: cfg, sizes: imgs.map((i) => ({ w: i.w, h: i.h })) }) });
      const j = (await res.json()) as Estimate & { error?: string };
      if (!res.ok) throw new Error(j.error ?? "error");
      setEst(j);
    } catch (e) {
      setMsg(String((e as Error).message));
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    if (!est || !images) return;
    setBusy("run");
    setMsg(null);
    const res = await fetch("/api/admin/lab", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "run", confirmed: true, analysisId, config: cfg, images, idempotencyKey: uid() }) });
    const j = (await res.json()) as { ids?: string[]; error?: string };
    if (!res.ok || !j.ids?.length) {
      setBusy(null);
      setMsg(t(`errors.${j.error ?? "generic"}` as "errors.generic"));
      return;
    }
    setEst(null);
    let pending = [...j.ids];
    const started = Date.now();
    while (pending.length) {
      await new Promise((r) => setTimeout(r, 4000));
      setMsg(t("running", { n: pending.length, s: Math.round((Date.now() - started) / 1000) }));
      const next: string[] = [];
      for (const id of pending) {
        const r = await fetch(`/api/admin/lab?id=${id}`, { cache: "no-store" }).catch(() => null);
        const s = (await r?.json().catch(() => null)) as { status?: string } | null;
        if (!s || s.status === "running" || s.status === "finishing") next.push(id);
      }
      pending = next;
      if (Date.now() - started > 10 * 60 * 1000) break;
    }
    setBusy(null);
    setMsg(t("done"));
    router.refresh();
  };

  const chatStep = async (i: number, confirmed: boolean) => {
    const c = CHATS[i]!;
    setBusy(`chat${i}`);
    const res = await fetch("/api/admin/lab", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "chat", analysisId, chatKind: c.kind, question: c.q, confirmed, idempotencyKey: uid() }) });
    const j = (await res.json()) as Estimate & { answer?: string; ms?: number; ttft?: number; cost?: number; images?: number; error?: string };
    setBusy(null);
    if (!res.ok) return setChat((x) => ({ ...x, [i]: { info: t(`errors.${j.error ?? "generic"}` as "errors.generic") } }));
    if (!confirmed) return setChat((x) => ({ ...x, [i]: { est: j } }));
    setChat((x) => ({ ...x, [i]: { answer: j.answer, info: t("chatInfo", { s: ((j.ms ?? 0) / 1000).toFixed(1), ttft: ((j.ttft ?? 0) / 1000).toFixed(1), cost: usd(j.cost ?? 0), images: j.images ?? 0 }) } }));
    router.refresh();
  };

  const sel = "rounded-lg border border-ink/15 bg-surface px-2 py-1 text-sm";
  return (
    <div className="space-y-4" data-testid="lab-runner">
      <div className="flex flex-wrap gap-2">
        {(["A", "B", "C"] as const).map((k) => (
          <button key={k} type="button" onClick={() => set(PRESETS[k])} disabled={!videoUrl} className={buttonClass.secondary} data-testid={`preset-${k}`}>
            {t(`preset.${k}`)}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          {t("source")}
          <select
            className={`${sel} mt-1 w-full`}
            value={cfg.source === "frameset" ? `fs:${cfg.frameset}` : cfg.source}
            onChange={(e) => {
              const v = e.target.value;
              set(v.startsWith("fs:") ? { source: "frameset", frameset: v.slice(3) } : { source: v as Cfg["source"], frameset: null });
            }}
          >
            <option value="stored">{t("sourceStored")}</option>
            <option value="video" disabled={!videoUrl}>
              {t("sourceVideo")}
            </option>
            {framesets.map((f) => (
              <option key={f.id} value={`fs:${f.id}`}>
                {t("sourceFrameset", { label: f.label })}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("frames")}
          <select className={`${sel} mt-1 w-full`} value={cfg.frames} disabled={cfg.source !== "video"} onChange={(e) => set({ frames: Number(e.target.value) })}>
            {[16, 20, 24].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("resolution")}
          <select className={`${sel} mt-1 w-full`} value={cfg.resolution} disabled={cfg.source !== "video"} onChange={(e) => set({ resolution: Number(e.target.value) })}>
            {[280, 384, 512, 768].map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("grouping")}
          <select className={`${sel} mt-1 w-full`} value={cfg.grouping} disabled={cfg.source !== "video"} onChange={(e) => set({ grouping: e.target.value as Cfg["grouping"] })}>
            <option value="sheets">{t("groupSheets")}</option>
            <option value="single">{t("groupSingle")}</option>
            <option value="mixed">{t("groupMixed")}</option>
          </select>
        </label>
        <label className="text-sm">
          {t("version")}
          <select className={`${sel} mt-1 w-full`} value={cfg.version} onChange={(e) => set({ version: e.target.value as Cfg["version"] })}>
            <option value="v1">V1</option>
            <option value="v2">V2</option>
          </select>
        </label>
        <label className="text-sm">
          {t("variant")}
          <select className={`${sel} mt-1 w-full`} value={cfg.variant} disabled={cfg.version !== "v2"} onChange={(e) => set({ variant: e.target.value as Cfg["variant"] })}>
            <option value="full">{t("variantFull")}</option>
            <option value="essential">{t("variantEssential")}</option>
          </select>
        </label>
        <label className="text-sm">
          {t("effort")}
          <select className={`${sel} mt-1 w-full`} value={cfg.effort} onChange={(e) => set({ effort: e.target.value as Cfg["effort"] })}>
            <option value="high">{t("effortHigh")}</option>
            <option value="medium">{t("effortMedium")}</option>
          </select>
        </label>
        <label className="text-sm">
          {t("prompt")}
          <select className={`${sel} mt-1 w-full`} value={cfg.prompt} onChange={(e) => set({ prompt: e.target.value })}>
            {prompts.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("model")}
          <select className={`${sel} mt-1 w-full`} value={cfg.model} onChange={(e) => set({ model: e.target.value })}>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("repetitions")}
          <select className={`${sel} mt-1 w-full`} value={cfg.repetitions} onChange={(e) => set({ repetitions: Number(e.target.value) })}>
            {[1, 2, 3].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("maxUsd")}
          <input type="number" min={0.05} max={2} step={0.05} className={`${sel} mt-1 w-full`} value={cfg.maxUsd} onChange={(e) => set({ maxUsd: Number(e.target.value) })} />
        </label>
      </div>

      <button type="button" onClick={prepare} disabled={busy !== null} className={buttonClass.primary} data-testid="lab-estimate">
        {busy === "prepare" ? t("preparing") : t("estimate")}
      </button>
      {prep ? <p className="text-xs text-muted">{prep}</p> : null}
      {est ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="lab-estimate-box">
          <p className="font-bold">{t("estimateLine", { v: usd(est.estimate), reps: cfg.repetitions, inTok: est.inTok, outTok: est.outTok })}</p>
          {est.reservation ? (
            <p className={est.reservation.ok ? "" : "font-bold text-red-700"} data-testid="lab-reservation">
              {est.reservation.ok
                ? t("reservationLine", { worst: usd(est.reservation.worstUsd), cap: usd(est.reservation.capUsd), expected: usd(est.reservation.expectedUsd), out: est.reservation.calls[0]?.maxOutput ?? 0 })
                : t("reservationBlocked", { cap: usd(est.reservation.capUsd), worst: usd(est.reservation.worstUsd ?? 0), min: usd(est.reservation.minimumWorstUsd ?? 0) })}
            </p>
          ) : null}
          {est.probable !== undefined ? <p>{t("probableLine", { v: usd(est.probable), fixed: est.fixedTok ?? 0, variable: est.variableTok ?? 0, measured: est.outMeasured ?? 0 })}</p> : null}
          <p>{t("budgetLine", { spent: usd(est.budget.spent), reserved: usd(est.budget.reserved), remaining: usd(est.budget.remaining), limit: est.budget.limit })}</p>
          {est.priceKnown === false ? <p>{t("priceUnknown")}</p> : null}
          {est.estimate > est.budget.remaining || est.estimate > cfg.maxUsd ? (
            <p className="font-bold text-red-700">{t("overBudget")}</p>
          ) : (
            <button type="button" onClick={run} disabled={busy !== null} className={`${buttonClass.primary} mt-2`} data-testid="lab-confirm">
              {t("confirm", { v: usd(est.estimate) })}
            </button>
          )}
        </div>
      ) : null}
      {msg ? <p className="text-sm" role="status">{msg}</p> : null}

      <div className="space-y-3 border-t border-ink/10 pt-4">
        <h3 className="font-bold">{t("chatTests")}</h3>
        {CHATS.map((c, i) => (
          <div key={i} className="rounded-2xl bg-mist/60 p-3 text-sm">
            <p>
              <b>{c.kind === "chat_general" ? t("chatGeneral") : t("chatAnalysis")}:</b> {c.q}
            </p>
            {chat[i]?.est ? (
              <div className="mt-2">
                <p>{t("estimateLine", { v: usd(chat[i]!.est!.estimate), reps: 1, inTok: chat[i]!.est!.inTok, outTok: chat[i]!.est!.outTok })} · {t("imagesNeeded", { n: chat[i]!.est!.images ?? 0 })}</p>
                <button type="button" onClick={() => chatStep(i, true)} disabled={busy !== null || chat[i]!.est!.estimate > chat[i]!.est!.budget.remaining} className={`${buttonClass.primary} mt-1`}>
                  {busy === `chat${i}` ? t("running", { n: 1, s: "…" }) : t("confirm", { v: usd(chat[i]!.est!.estimate) })}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => chatStep(i, false)} disabled={busy !== null} className={`${buttonClass.secondary} mt-2`}>
                {t("estimate")}
              </button>
            )}
            {chat[i]?.info ? <p className="mt-2 text-xs text-muted">{chat[i]!.info}</p> : null}
            {chat[i]?.answer ? (
              <div className="mt-2 rounded-xl bg-surface p-3">
                <Markdown text={chat[i]!.answer!} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

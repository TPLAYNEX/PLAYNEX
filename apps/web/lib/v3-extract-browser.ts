"use client";

import { Cancelled, deadline, matchesStored, resolveFrames, StepFailed, TimedOut, visualCorrelation, visualVerdict, waitEvent, withTimeout, type CropPlan, type Extracted, type MatchVerdict } from "@playnex/core";

/**
 * GNOHUB V3 · extracción de recortes en el NAVEGADOR (iPhone/Safari incluido) sin esperas infinitas.
 *
 * Causa del bloqueo en iPhone: se esperaba «loadeddata» sin límite; Safari en iOS no descarga ni
 * descodifica un vídeo que no se reproduce (ignora preload), así que ese evento podía no llegar nunca.
 * Ahora: se espera «loadedmetadata» con límite, se fuerza la descodificación con play() silencioso y
 * pausa (permitido en iOS con muted + playsInline), cada búsqueda y cada fotograma tienen límite, hay un
 * límite TOTAL, se puede cancelar y siempre se limpia (vídeo, URLs y escuchadores).
 * Velocidad: se recorta en el mismo momento de elegir el fotograma (sin segunda búsqueda) y no se busca
 * si el vídeo ya está en esa posición. Precisión: el tiempo es el del fotograma PRESENTADO (rVFC); si el
 * navegador no lo da, ese recorte se excluye (no se usa el tiempo pedido).
 */
export const EXTRACT_LIMITS = {
  metadataMs: 20_000,
  remoteMetadataMs: 40_000,
  decodeMs: 20_000,
  playMs: 5_000,
  seekMs: 8_000,
  frameMs: 700,
  totalLocalMs: 120_000,
  totalRemoteMs: 180_000,
  maxLocalBytes: 1_500_000_000,
} as const;

export type Progress = { phase: "load" | "check" | "frames" | "done"; done: number; total: number };
export type Correspondence = { dims: { ok: boolean; issues: string[] }; visual: MatchVerdict | null; source: "stored" | "local"; ok: boolean; reason: string };
export type Shot = { role: string; blob: Blob; dataUrl: string; w: number; h: number };
export type ExtractOut = { correspondence: Correspondence; got: Extracted[]; shots: Shot[] };

type RVFC = (cb: (now: number, m: { mediaTime: number }) => void) => number;

const THUMB_W = 24;
const THUMB_H = 42;
function grayThumb(src: CanvasImageSource, w: number, h: number, rotate180 = false): number[] {
  const c = document.createElement("canvas");
  c.width = THUMB_W;
  c.height = THUMB_H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  if (rotate180) {
    ctx.translate(THUMB_W, THUMB_H);
    ctx.rotate(Math.PI);
  }
  ctx.drawImage(src, 0, 0, w, h, 0, 0, THUMB_W, THUMB_H);
  const d = ctx.getImageData(0, 0, THUMB_W, THUMB_H).data;
  const out: number[] = [];
  for (let i = 0; i < d.length; i += 4) out.push(0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!);
  return out;
}
async function loadImage(url: string, signal: AbortSignal, ms: number): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  const p = waitEvent(img, ["load"], { timeoutMs: ms, step: "imagen del impacto", signal, fail: ["error"] });
  img.src = url;
  await p;
  return img;
}

export async function extractCrops(o: { src: string; remote: boolean; plan: CropPlan; impactUrl: string | null; signal: AbortSignal; onProgress: (p: Progress) => void }): Promise<ExtractOut> {
  const { plan, signal } = o;
  const total = deadline(o.remote ? EXTRACT_LIMITS.totalRemoteMs : EXTRACT_LIMITS.totalLocalMs);
  const v = document.createElement("video");
  if (o.remote) v.crossOrigin = "anonymous";
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.setAttribute("playsinline", "");
  v.setAttribute("webkit-playsinline", "");
  v.preload = "auto";
  v.setAttribute("aria-hidden", "true");
  // Visible para el motor (1 px, casi transparente): Safari solo presenta fotogramas de vídeos que «pinta»
  v.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;pointer-events:none;z-index:-1";
  document.body.appendChild(v);
  try {
    o.onProgress({ phase: "load", done: 0, total: plan.targets.length });
    const meta = waitEvent(v, ["loadedmetadata"], { timeoutMs: total.guard("metadatos", o.remote ? EXTRACT_LIMITS.remoteMetadataMs : EXTRACT_LIMITS.metadataMs, signal), step: "cargar el vídeo", signal, fail: ["error"] });
    v.src = o.src;
    v.load();
    await meta;
    // Forzar descodificación (iOS no la hace sin reproducir); si play() no responde, se sigue con límite
    try {
      await withTimeout(v.play(), total.guard("reproducir", EXTRACT_LIMITS.playMs, signal), "reproducir", signal);
    } catch (e) {
      if (e instanceof Cancelled) throw e;
    }
    v.pause();
    if (v.readyState < 2) await waitEvent(v, ["loadeddata", "canplay"], { timeoutMs: total.guard("descodificar", EXTRACT_LIMITS.decodeMs, signal), step: "descodificar el vídeo", signal, fail: ["error"] });

    // 1) Correspondencia con el análisis: dimensiones y duración y, si hay, imagen del impacto guardada
    o.onProgress({ phase: "check", done: 0, total: plan.targets.length });
    const dims = matchesStored(plan.video, { w: v.videoWidth, h: v.videoHeight, duration: v.duration });

    const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: RVFC }).requestVideoFrameCallback;
    const frameTime = () =>
      new Promise<number | null>((res) => {
        if (!rvfc) return res(null);
        const timer = setTimeout(() => res(null), EXTRACT_LIMITS.frameMs);
        rvfc.call(v, (_n, m) => (clearTimeout(timer), res(m.mediaTime)));
      });
    const seek = async (s: number) => {
      if (Math.abs(v.currentTime - s) < 1e-4) return;
      const done = waitEvent(v, ["seeked"], { timeoutMs: total.guard("buscar", EXTRACT_LIMITS.seekMs, signal), step: "buscar un fotograma", signal, fail: ["error"] });
      v.currentTime = s;
      await done;
    };
    let visual: MatchVerdict | null = null;
    if (dims.ok && o.impactUrl) {
      try {
        const img = await loadImage(o.impactUrl, signal, total.guard("imagen del impacto", 15_000, signal));
        await seek(Math.min(v.duration - 0.001, Math.max(0, plan.impactT)));
        const frame = grayThumb(v, v.videoWidth, v.videoHeight);
        const stored = grayThumb(img, img.naturalWidth, img.naturalHeight);
        const rotated = grayThumb(img, img.naturalWidth, img.naturalHeight, true);
        const c0 = visualCorrelation(frame, stored);
        const c1 = visualCorrelation(frame, rotated);
        visual = visualVerdict(c0 === null && c1 === null ? null : Math.max(c0 ?? -1, c1 ?? -1));
      } catch (e) {
        if (e instanceof Cancelled) throw e;
        visual = { ok: false, reason: "no se pudo leer la imagen del impacto guardada" };
      }
    }
    const source = o.remote ? "stored" : "local";
    // Un vídeo LOCAL solo se acepta si además coincide visualmente; el original guardado ya es el del análisis
    const ok = dims.ok && (source === "stored" || visual?.ok === true);
    const reason = !dims.ok ? dims.issues.join("; ") : source === "local" && !visual ? "no hay imagen del impacto guardada para comprobar el vídeo local" : source === "local" && !visual!.ok ? visual!.reason : visual?.reason ?? "original guardado del análisis";
    const correspondence: Correspondence = { dims, visual, source, ok, reason };
    if (!ok) return { correspondence, got: [], shots: [] };

    // 2) Fotogramas REALES distintos y ordenados; el recorte se hace al elegir cada uno (sin segunda búsqueda)
    const tiny = document.createElement("canvas");
    tiny.width = 24;
    tiny.height = 24;
    const tctx = tiny.getContext("2d", { willReadFrequently: true })!;
    const hashFrame = () => {
      tctx.drawImage(v, 0, 0, 24, 24);
      const d = tctx.getImageData(0, 0, 24, 24).data;
      let h = 0x811c9dc5;
      for (let i = 0; i < d.length; i += 4) h = Math.imul(h ^ (d[i]! >> 3) ^ ((d[i + 1]! >> 3) << 5) ^ ((d[i + 2]! >> 3) << 10), 0x01000193) >>> 0;
      return h.toString(16);
    };
    let last: { s: number; r: { mediaTime: number | null; hash: string | null } } | null = null;
    const probe = async (s: number) => {
      const at = Math.min(v.duration - 0.001, Math.max(0, s));
      if (last && Math.abs(last.s - at) < 1e-6 && Math.abs(v.currentTime - at) < 1e-4) return last.r;
      const when = frameTime();
      await seek(at);
      const r = { mediaTime: await when, hash: hashFrame() };
      last = { s: at, r };
      return r;
    };
    const shots: Shot[] = [];
    const got: Extracted[] = [];
    let n = 0;
    const byRole = new Map(plan.targets.map((t) => [t.role, t]));
    const resolved = await resolveFrames(
      plan.targets.map((tg) => ({ role: tg.role, tAbs: tg.tAbs })),
      probe,
      {
        onChosen: async (ft, f) => {
          const tg = byRole.get(ft.role)!;
          const t0 = performance.now();
          const c = document.createElement("canvas");
          c.width = tg.outW;
          c.height = tg.outH;
          const ctx = c.getContext("2d")!;
          ctx.imageSmoothingQuality = "high";
          // Solo se recorta (y, si hace falta, se REDUCE); nunca se amplía: outW/outH ≤ caja original
          ctx.drawImage(v, tg.box.x, tg.box.y, tg.box.w, tg.box.h, 0, 0, tg.outW, tg.outH);
          const blob = await withTimeout(new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.92)), total.guard("recortar", 10_000, signal), "recortar", signal);
          if (!blob) throw new StepFailed("recortar", "el navegador no generó la imagen");
          const dataUrl = await withTimeout(
            new Promise<string>((res, rej) => {
              const fr = new FileReader();
              fr.onload = () => res(String(fr.result));
              fr.onerror = () => rej(new StepFailed("recortar", "lectura"));
              fr.readAsDataURL(blob);
            }),
            total.guard("recortar", 10_000, signal),
            "recortar",
            signal,
          );
          shots.push({ role: tg.role, blob, dataUrl, w: c.width, h: c.height });
          got.push({ role: tg.role, tRequested: tg.tAbs, tObtained: f.tObtained, w: c.width, h: c.height, ms: Math.round(performance.now() - t0), adjusted: f.adjusted, hash: f.hash });
          o.onProgress({ phase: "frames", done: ++n, total: plan.targets.length });
        },
      },
    );
    for (const [i, tg] of plan.targets.entries()) {
      const r = resolved[i]!;
      if (r.excluded || r.seekS === null) got.push({ role: tg.role, tRequested: tg.tAbs, tObtained: r.tObtained, w: 0, h: 0, ms: 0, excluded: r.excluded ?? "sin fotograma" });
    }
    o.onProgress({ phase: "done", done: n, total: plan.targets.length });
    return { correspondence, got, shots };
  } finally {
    try {
      v.pause();
    } catch {
      /* nada */
    }
    v.removeAttribute("src");
    v.load();
    v.remove();
  }
}

export const isCancelled = (e: unknown) => e instanceof Cancelled;
export const timeoutStep = (e: unknown) => (e instanceof TimedOut ? e.step : null);

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

/**
 * Modo de validación: esqueleto sobre el vídeo (o solo el esqueleto si el vídeo no se guardó),
 * articulaciones detectadas con su visibilidad, ángulos del fotograma actual, evolución temporal de
 * las variables con las fases y los rangos de referencia usados, y salto a los fotogramas clave.
 */
type Frame = { t: number; lm: { x: number; y: number; v: number }[] | null };
type Series = { t: number; knee: number | null; elbow: number | null; wristSpeed: number | null }[];
type Marker = { key: string; t: number };
type Band = { label: string; preferred: [number, number]; color: string };

const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

export function ValidationViewer({
  src,
  frames,
  series,
  markers,
  bands,
  aspect,
}: {
  src: string | null;
  frames: Frame[];
  series: Series;
  markers: Marker[];
  bands: Band[];
  aspect: number;
}) {
  const t = useTranslations("Vision.validate");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const t0 = frames[0]?.t ?? 0;
  const t1 = frames[frames.length - 1]?.t ?? 1;
  const [time, setTime] = useState(t0);
  const nearest = useMemo(() => {
    let best = 0;
    frames.forEach((f, i) => {
      if (Math.abs(f.t - time) < Math.abs(frames[best]!.t - time)) best = i;
    });
    return best;
  }, [frames, time]);
  const cur = series[nearest];

  // Dibuja el esqueleto del fotograma más cercano
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.width = r.width * devicePixelRatio;
    c.height = r.height * devicePixelRatio;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!src) {
      ctx.fillStyle = "#0a1f24";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    const lm = frames[nearest]?.lm;
    if (!lm) return;
    const P = (i: number) => ({ x: lm[i]!.x * c.width, y: lm[i]!.y * c.height, v: lm[i]!.v });
    ctx.lineWidth = 3 * devicePixelRatio;
    for (const [a, b] of BONES) {
      const pa = P(a), pb = P(b);
      if (pa.v < 0.3 || pb.v < 0.3) continue;
      ctx.strokeStyle = Math.min(pa.v, pb.v) >= 0.5 ? "#3EF0B0" : "#F59E0B";
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    for (const j of JOINTS) {
      const p = P(j);
      ctx.fillStyle = p.v >= 0.5 ? "#ffffff" : "#ef4444";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4 * devicePixelRatio, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [frames, nearest, src]);

  const go = (s: number) => {
    setTime(s);
    if (videoRef.current) videoRef.current.currentTime = s;
  };

  // Gráfica de la evolución temporal
  const W = 640, H = 180;
  const xOf = (s: number) => ((s - t0) / Math.max(0.01, t1 - t0)) * W;
  const yAng = (a: number) => H - (Math.max(0, Math.min(180, a)) / 180) * H;
  const maxSp = Math.max(1, ...series.map((s) => s.wristSpeed ?? 0));
  const ySp = (v: number) => H - (v / maxSp) * H;
  const line = (get: (s: Series[number]) => number | null, y: (v: number) => number) =>
    series
      .map((s) => ({ s, v: get(s) }))
      .filter((p) => p.v !== null)
      .map((p, i) => `${i ? "L" : "M"}${xOf(p.s.t).toFixed(1)},${y(p.v!).toFixed(1)}`)
      .join(" ");

  return (
    <div className="space-y-3" data-testid="validation-viewer">
      <div className="relative w-full overflow-hidden rounded-xl bg-ink" style={{ aspectRatio: String(aspect) }}>
        {src ? (
          <video ref={videoRef} src={src} className="absolute inset-0 h-full w-full" playsInline muted controls onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} />
        ) : null}
        <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />
      </div>
      {!src ? <p className="text-xs text-muted">{t("noVideo")}</p> : null}
      <input type="range" min={t0} max={t1} step={0.01} value={time} onChange={(e) => go(Number(e.target.value))} className="w-full" aria-label={t("time")} />
      <div className="flex flex-wrap gap-1.5 text-xs">
        {markers.map((m) => (
          <button key={m.key} type="button" onClick={() => go(m.t)} className="rounded-full bg-mist px-3 py-1 font-bold hover:bg-brand/20">
            {t(`phases.${m.key}` as "phases.impact")} · {m.t.toFixed(2)} s
          </button>
        ))}
      </div>
      <p className="text-sm" data-testid="validation-current">
        {t("current", { t: time.toFixed(2) })} · {t("knee")}: {cur?.knee ?? "—"}° · {t("elbow")}: {cur?.elbow ?? "—"}° · {t("wrist")}: {cur?.wristSpeed ?? "—"}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl bg-surface" role="img" aria-label={t("chart")}>
        {bands.map((b) => (
          <rect key={b.label} x={0} width={W} y={yAng(b.preferred[1])} height={Math.max(1, yAng(b.preferred[0]) - yAng(b.preferred[1]))} fill={b.color} opacity={0.12} />
        ))}
        {markers.map((m) => (
          <line key={m.key} x1={xOf(m.t)} x2={xOf(m.t)} y1={0} y2={H} stroke="#94a3b8" strokeDasharray="4 3" />
        ))}
        <path d={line((s) => s.knee, yAng)} fill="none" stroke="#0E9E92" strokeWidth={2} />
        <path d={line((s) => s.elbow, yAng)} fill="none" stroke="#7C3AED" strokeWidth={2} />
        <path d={line((s) => s.wristSpeed, ySp)} fill="none" stroke="#F59E0B" strokeWidth={1.5} />
        <line x1={xOf(time)} x2={xOf(time)} y1={0} y2={H} stroke="#0a1f24" strokeWidth={1.5} />
      </svg>
      <p className="text-xs text-muted">{t("legend")}</p>
    </div>
  );
}

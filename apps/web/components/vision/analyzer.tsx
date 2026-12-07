"use client";

/**
 * PLAYNEX Vision · analizador en el propio dispositivo.
 * El vídeo NO sale del móvil salvo que el jugador decida guardarlo: aquí se
 * extrae el esqueleto (MediaPipe Pose, Apache 2.0), se calculan las métricas
 * con @playnex/core y al servidor solo se envían esos datos.
 */
import {
  ALGORITHM_VERSION,
  compressPose,
  computeMetrics,
  qualityReport,
  type Calibration,
  type CameraView,
  type Metric,
  type PoseFrame,
  type QualityReport,
} from "@playnex/core";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { saveAnalysis } from "@/app/actions/vision";
import { buttonClass, Field, Input, Select } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

const MP_VERSION = "0.10.14";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const SAMPLE_FPS = 10;
const MAX_SECONDS = 120;
const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

type Phase = "pick" | "ready" | "calibrating" | "analyzing" | "done" | "saving";

export function VisionAnalyzer({ userId }: { userId: string }) {
  const t = useTranslations("Vision.analyzer");
  const tm = useTranslations("Vision.metrics");
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [view, setView] = useState<CameraView>("back");
  const [kind, setKind] = useState<"training" | "match">("training");
  const [title, setTitle] = useState("");
  const [consentOthers, setConsentOthers] = useState(false);
  const [keepVideo, setKeepVideo] = useState(false);
  const [consentTraining, setConsentTraining] = useState(false);
  const [corners, setCorners] = useState<{ x: number; y: number }[]>([]);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ frames: PoseFrame[]; quality: QualityReport; metrics: Metric[]; duration: number; width: number; height: number } | null>(null);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) return setError("notVideo");
    if (url) URL.revokeObjectURL(url);
    setError(null);
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setCorners([]);
    setResult(null);
    setPhase("ready");
  };

  // Dibuja las esquinas marcadas y, si hay, el último esqueleto
  const draw = (lm?: { x: number; y: number; v: number }[] | null) => {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c) return;
    c.width = v.clientWidth;
    c.height = v.clientHeight;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineWidth = 3;
    if (lm) {
      ctx.strokeStyle = "#2bd4c4";
      for (const [a, b] of BONES) {
        const p = lm[a];
        const q = lm[b];
        if (!p || !q || p.v < 0.5 || q.v < 0.5) continue;
        ctx.beginPath();
        ctx.moveTo(p.x * c.width, p.y * c.height);
        ctx.lineTo(q.x * c.width, q.y * c.height);
        ctx.stroke();
      }
    }
    ctx.fillStyle = "#0d4c5a";
    ctx.strokeStyle = "#ffffff";
    corners.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p.x * c.width, p.y * c.height, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 11px sans-serif";
      ctx.fillText(String(i + 1), p.x * c.width - 3, p.y * c.height + 4);
      ctx.fillStyle = "#0d4c5a";
    });
  };

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corners]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (phase !== "calibrating") return;
    const r = e.currentTarget.getBoundingClientRect();
    const next = [...corners, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }];
    setCorners(next);
    if (next.length === 4) setPhase("ready");
  };

  const seek = (v: HTMLVideoElement, time: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        v.removeEventListener("seeked", done);
        resolve();
      };
      v.addEventListener("seeked", done);
      v.currentTime = time;
    });

  const analyze = async () => {
    const v = videoRef.current;
    if (!v || !file) return;
    setError(null);
    setPhase("analyzing");
    setProgress(0);
    try {
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      const landmarker = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: 1,
      });
      v.pause();
      const duration = Math.min(v.duration, MAX_SECONDS);
      const total = Math.max(1, Math.floor(duration * SAMPLE_FPS));
      const frames: PoseFrame[] = [];
      for (let i = 0; i < total; i++) {
        const time = i / SAMPLE_FPS;
        await seek(v, time);
        const res = landmarker.detectForVideo(v, Math.round(time * 1000) + 1);
        const lm = res.landmarks?.[0]?.map((p) => ({ x: p.x, y: p.y, v: p.visibility ?? 0 })) ?? null;
        frames.push({ t: time, lm });
        if (i % 3 === 0) {
          draw(lm);
          setProgress(Math.round(((i + 1) / total) * 100));
        }
      }
      landmarker.close();
      const width = v.videoWidth;
      const height = v.videoHeight;
      const quality = qualityReport(frames, width, height, duration);
      const calibration: Calibration | null = corners.length === 4 ? { corners: corners as unknown as Calibration["corners"] } : null;
      const metrics = computeMetrics(frames, { width, height, view, calibration });
      setResult({ frames, quality, metrics, duration, width, height });
      setProgress(100);
      setPhase("done");
    } catch {
      setError("analysisFailed");
      setPhase("ready");
    }
  };

  const save = async () => {
    if (!result || !file) return;
    if (!consentOthers) return setError("consentOthers");
    setPhase("saving");
    setError(null);
    const videoId = crypto.randomUUID();
    let storagePath: string | null = null;
    if (keepVideo) {
      const ext = EXT[file.type];
      if (!ext) {
        setPhase("done");
        return setError("format");
      }
      storagePath = `${userId}/${videoId}.${ext}`;
      const { error: upErr } = await createClient().storage.from("vision-videos").upload(storagePath, file, { contentType: file.type });
      if (upErr) {
        setPhase("done");
        return setError("upload");
      }
    }
    const res = await saveAnalysis({
      video: {
        kind,
        cameraView: view,
        title,
        durationSeconds: result.duration,
        width: result.width,
        height: result.height,
        consentOthers,
        consentTraining: keepVideo && consentTraining,
        storagePath,
        videoId,
      },
      framesAnalyzed: result.quality.frames,
      framesWithPlayer: result.quality.framesWithPlayer,
      quality: result.quality,
      calibration: corners.length === 4 ? { corners } : null,
      pose: compressPose(result.frames),
      metrics: result.metrics,
      algorithmVersion: ALGORITHM_VERSION,
    });
    if (res.error || !res.id) {
      setPhase("done");
      // Las claves de error con punto («vision.x») se guardan con guion bajo en los textos
      return setError((res.error ?? "generic").replace(".", "_"));
    }
    router.push(`/vision/analysis/${res.id}`);
  };

  const busy = phase === "analyzing" || phase === "saving";

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {t(`errors.${error}` as "errors.generic")}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={`${buttonClass.brand} cursor-pointer justify-center`}>
          {t("record")}
          <input type="file" accept="video/*" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} />
        </label>
        <label className={`${buttonClass.secondary} cursor-pointer justify-center`}>
          {t("choose")}
          <input type="file" accept="video/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} data-testid="vision-file" />
        </label>
      </div>
      <p className="text-sm text-muted">{t("protocol")}</p>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("view")} htmlFor="v-view" hint={t("viewHint")}>
          <Select id="v-view" value={view} onChange={(e) => setView(e.target.value as CameraView)} disabled={busy}>
            {(["back", "side", "front", "other"] as const).map((x) => (
              <option key={x} value={x}>
                {t(`views.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("kind")} htmlFor="v-kind">
          <Select id="v-kind" value={kind} onChange={(e) => setKind(e.target.value as "training" | "match")} disabled={busy}>
            <option value="training">{t("kinds.training")}</option>
            <option value="match">{t("kinds.match")}</option>
          </Select>
        </Field>
        <Field label={t("title")} htmlFor="v-title">
          <Input id="v-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
        </Field>
      </div>

      {url ? (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-2xl bg-ink">
            <video ref={videoRef} src={url} className="block w-full" playsInline muted controls={phase === "ready" || phase === "done"} onLoadedMetadata={() => draw()} />
            <canvas
              ref={canvasRef}
              onClick={onCanvasClick}
              className={`absolute inset-0 h-full w-full ${phase === "calibrating" ? "cursor-crosshair" : "pointer-events-none"}`}
              aria-hidden="true"
            />
          </div>
          {phase === "calibrating" ? (
            <p className="rounded-xl bg-mist p-3 text-sm">{t("calibrateHelp", { n: corners.length + 1 })}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {phase === "ready" ? (
              <>
                <button type="button" className={buttonClass.secondary} onClick={() => { setCorners([]); setPhase("calibrating"); }}>
                  {corners.length === 4 ? t("recalibrate") : t("calibrate")}
                </button>
                <button type="button" className={buttonClass.primary} onClick={analyze}>
                  {t("analyze")}
                </button>
              </>
            ) : null}
          </div>
          {corners.length === 4 && phase !== "calibrating" ? <p className="text-xs text-muted">{t("calibrated")}</p> : null}
          {phase === "analyzing" ? (
            <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-full bg-mist">
              <div className="h-full bg-petrol transition-all" style={{ width: `${progress}%` }} />
            </div>
          ) : null}
          {phase === "analyzing" ? <p className="text-sm text-muted">{t("analyzing", { p: progress })}</p> : null}
        </div>
      ) : null}

      {result && (phase === "done" || phase === "saving") ? (
        <div className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold">{result.quality.usable ? t("qualityOk") : t("qualityBad")}</h2>
          <p className="text-sm text-muted">
            {t("qualityLine", { player: Math.round(result.quality.playerRatio * 100), fps: result.quality.fps, frames: result.quality.frames })}
          </p>
          {result.quality.problems.length ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-red-800">
              {result.quality.problems.map((p) => (
                <li key={p}>{t(`problems.${p}`)}</li>
              ))}
            </ul>
          ) : null}
          <ul className="divide-y divide-ink/10 text-sm">
            {result.metrics.map((m) => (
              <li key={m.code} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{tm(`${m.code}.name` as "knee_flexion_p90.name")}</span>
                <span className="flex items-center gap-2">
                  <span className="font-bold">{m.value === null ? "—" : `${m.value.toLocaleString()} ${m.unit}`}</span>
                  <span className="rounded-full bg-mist px-2 py-0.5 text-xs">{t(`kindsMetric.${m.kind}`)}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={consentOthers} onChange={(e) => setConsentOthers(e.target.checked)} className="mt-1 h-4 w-4 accent-petrol" />
              <span>{t("consentOthers")}</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={keepVideo} onChange={(e) => setKeepVideo(e.target.checked)} className="mt-1 h-4 w-4 accent-petrol" />
              <span>{t("keepVideo")}</span>
            </label>
            {keepVideo ? (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={consentTraining} onChange={(e) => setConsentTraining(e.target.checked)} className="mt-1 h-4 w-4 accent-petrol" />
                <span>{t("consentTraining")}</span>
              </label>
            ) : null}
          </div>
          <button type="button" className={buttonClass.primary} onClick={save} disabled={phase === "saving"}>
            {phase === "saving" ? t("saving") : t("save")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

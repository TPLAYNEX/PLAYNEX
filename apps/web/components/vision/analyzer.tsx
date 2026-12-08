"use client";

/**
 * PLAYNEX Vision · analizador en el propio dispositivo.
 * El vídeo NO sale del móvil salvo que el jugador decida guardarlo: aquí se
 * extrae el esqueleto (MediaPipe Pose, Apache 2.0), se calculan las métricas
 * con @playnex/core y al servidor solo se envían esos datos.
 *
 * Flujo: el jugador elige el golpe (o lo deja en blanco para que se detecte),
 * sube la toma obligatoria para ese golpe y, si quiere, las opcionales.
 */
import {
  ALGORITHM_VERSION,
  compressPose,
  computeMetrics,
  contactMetrics,
  detectStroke,
  findContact,
  qualityReport,
  type Calibration,
  type CameraView,
  type Contact,
  type Metric,
  type PoseFrame,
  type QualityReport,
  type Stroke,
  type StrokeDetection,
  type StrokeGuide,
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
const VIEWS: CameraView[] = ["back", "side", "front", "other"];

export type GuideSummary = Pick<StrokeGuide, "stroke" | "category" | "required_view" | "optional_views">;
const CATEGORIES = ["attack", "defense", "transition"] as const;

type TakeResult = {
  view: CameraView;
  file: File;
  frames: PoseFrame[];
  quality: QualityReport;
  metrics: Metric[];
  contact: Contact | null;
  detection: StrokeDetection | null;
  /** Esqueleto 3D en metros en el impacto: [x, y, z, visibilidad] × 33 */
  pose3d: number[][] | null;
  corners: { x: number; y: number }[];
  duration: number;
  width: number;
  height: number;
};

type Phase = "pick" | "ready" | "calibrating" | "analyzing" | "done";

/** Una toma: elegir/grabar el vídeo, calibrar (opcional) y analizar. */
function Take({
  view,
  required,
  detect,
  disabled,
  onResult,
}: {
  view: CameraView;
  required: boolean;
  detect: boolean;
  disabled: boolean;
  onResult: (r: TakeResult | null) => void;
}) {
  const t = useTranslations("Vision.analyzer");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [corners, setCorners] = useState<{ x: number; y: number }[]>([]);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [quality, setQuality] = useState<QualityReport | null>(null);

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
    setQuality(null);
    onResult(null);
    setPhase("ready");
  };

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
      const world: (number[][] | null)[] = [];
      for (let i = 0; i < total; i++) {
        const time = i / SAMPLE_FPS;
        await seek(v, time);
        const res = landmarker.detectForVideo(v, Math.round(time * 1000) + 1);
        const lm = res.landmarks?.[0]?.map((p) => ({ x: p.x, y: p.y, v: p.visibility ?? 0 })) ?? null;
        frames.push({ t: time, lm });
        const wl = res.worldLandmarks?.[0];
        world.push(wl ? wl.map((p, k) => [p.x, p.y, p.z, res.landmarks?.[0]?.[k]?.visibility ?? 0]) : null);
        if (i % 3 === 0) {
          draw(lm);
          setProgress(Math.round(((i + 1) / total) * 100));
        }
      }
      landmarker.close();
      const width = v.videoWidth;
      const height = v.videoHeight;
      const q = qualityReport(frames, width, height, duration);
      const calibration: Calibration | null = corners.length === 4 ? { corners: corners as unknown as Calibration["corners"] } : null;
      const contact = findContact(frames, width, height);
      const metrics = [...computeMetrics(frames, { width, height, view, calibration }), ...contactMetrics(frames, contact, { width, height, view })];
      const detection = detect ? detectStroke(frames, { width, height, calibration }) : null;
      // Muestra la posición en el impacto sobre el vídeo
      if (contact) {
        await seek(v, contact.t);
        draw(frames[contact.index]?.lm ?? null);
      }
      setQuality(q);
      setProgress(100);
      setPhase("done");
      const pose3d = contact ? (world[contact.index] ?? null) : null;
      onResult({ view, file, frames, quality: q, metrics, contact, detection, pose3d, corners, duration, width, height });
    } catch {
      setError("analysisFailed");
      setPhase("ready");
    }
  };

  const busy = disabled || phase === "analyzing";

  return (
    <div className="space-y-3 rounded-2xl border border-ink/10 bg-white p-4" data-testid={`take-${view}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{t("takeTitle", { view: t(`views.${view}`) })}</h3>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${required ? "bg-petrol text-white" : "bg-mist text-ink"}`}>
          {required ? t("takeRequired") : t("takeOptional")}
        </span>
      </div>
      <p className="text-sm text-muted">{t(`howTo.${view}`)}</p>
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {t(`errors.${error}` as "errors.generic")}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`${buttonClass.brand} cursor-pointer justify-center`}>
          {t("record")}
          <input type="file" accept="video/*" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} />
        </label>
        <label className={`${buttonClass.secondary} cursor-pointer justify-center`}>
          {t("choose")}
          <input type="file" accept="video/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} data-testid={`vision-file-${view}`} />
        </label>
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
          {phase === "calibrating" ? <p className="rounded-xl bg-mist p-3 text-sm">{t("calibrateHelp", { n: corners.length + 1 })}</p> : null}
          {phase === "ready" ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass.secondary} disabled={busy} onClick={() => { setCorners([]); setPhase("calibrating"); }}>
                {corners.length === 4 ? t("recalibrate") : t("calibrate")}
              </button>
              <button type="button" className={buttonClass.primary} disabled={busy} onClick={analyze}>
                {t("analyze")}
              </button>
            </div>
          ) : null}
          {corners.length === 4 && phase !== "calibrating" ? <p className="text-xs text-muted">{t("calibrated")}</p> : null}
          {phase === "analyzing" ? (
            <>
              <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-full bg-mist">
                <div className="h-full bg-petrol transition-all" style={{ width: `${progress}%` }} />
              </div>
              <p className="text-sm text-muted">{t("analyzing", { p: progress })}</p>
            </>
          ) : null}
          {phase === "done" && quality ? (
            <div className="text-sm">
              <p className="font-semibold">{quality.usable ? t("qualityOk") : t("qualityBad")}</p>
              <p className="text-muted">{t("qualityLine", { player: Math.round(quality.playerRatio * 100), fps: quality.fps, frames: quality.frames })}</p>
              {quality.problems.length ? (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-amber-800">
                  {quality.problems.map((p) => (
                    <li key={p}>{t(`problems.${p}`)}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function VisionAnalyzer({ userId, guides }: { userId: string; guides: GuideSummary[] }) {
  const t = useTranslations("Vision.analyzer");
  const ts = useTranslations("Vision.admin.strokes");
  const tc = useTranslations("Vision.categories");
  const router = useRouter();
  const [chosen, setChosen] = useState<Stroke | "">("");
  const [autoView, setAutoView] = useState<CameraView>("back");
  const [correction, setCorrection] = useState<Stroke | "">("");
  const [results, setResults] = useState<Record<string, TakeResult | null>>({});
  const [title, setTitle] = useState("");
  const [consentOthers, setConsentOthers] = useState(false);
  const [keepVideo, setKeepVideo] = useState(false);
  const [consentTraining, setConsentTraining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guideOf = (s: Stroke | "") => guides.find((g) => g.stroke === s);
  const main = results.main ?? null;
  const detection = main?.detection ?? null;
  const finalStroke: Stroke | "" = chosen || correction || detection?.stroke || "";
  const source = chosen ? "user" : correction && correction !== detection?.stroke ? "corrected" : detection?.stroke ? "detected" : null;
  const mainView: CameraView = chosen ? (guideOf(chosen)?.required_view ?? "back") : autoView;
  const guide = guideOf(finalStroke);
  const extraViews = guide ? [guide.required_view, ...guide.optional_views].filter((v) => v !== mainView) : [];

  // Cambiar el golpe o la toma principal reinicia las tomas (cambian las que se piden)
  const changeStroke = (s: Stroke | "") => {
    setChosen(s);
    setCorrection("");
    setResults({});
    setError(null);
  };
  const setResult = (key: string) => (r: TakeResult | null) => setResults((prev) => ({ ...prev, [key]: r }));

  const save = async (inGlobal: boolean) => {
    if (!main) return;
    if (!finalStroke) return setError("vision_stroke_required");
    if (!consentOthers) return setError("consentOthers");
    setSaving(true);
    setError(null);
    const takeGroup = crypto.randomUUID();
    const takes: { key: string; r: TakeResult }[] = [
      { key: "main", r: main },
      ...extraViews.flatMap((v) => (results[v] ? [{ key: v, r: results[v]! }] : [])),
    ];
    let mainId: string | null = null;
    for (const { key, r } of takes) {
      const videoId = crypto.randomUUID();
      let storagePath: string | null = null;
      if (keepVideo) {
        const ext = EXT[r.file.type];
        if (!ext) {
          setSaving(false);
          return setError("format");
        }
        storagePath = `${userId}/${videoId}.${ext}`;
        const { error: upErr } = await createClient().storage.from("vision-videos").upload(storagePath, r.file, { contentType: r.file.type });
        if (upErr) {
          setSaving(false);
          return setError("upload");
        }
      }
      const primary = key === "main";
      const res = await saveAnalysis({
        video: {
          kind: "training",
          cameraView: r.view,
          title,
          durationSeconds: r.duration,
          width: r.width,
          height: r.height,
          consentOthers,
          consentTraining: keepVideo && consentTraining,
          storagePath,
          videoId,
          stroke: finalStroke,
          strokeSource: source,
          strokeConfidence: primary && source !== "user" ? (detection?.confidence ?? null) : null,
          takeGroup,
          primary,
          inGlobal,
        },
        pose3d: r.pose3d,
        contactT: r.contact?.t ?? null,
        framesAnalyzed: r.quality.frames,
        framesWithPlayer: r.quality.framesWithPlayer,
        quality: r.quality,
        calibration: r.corners.length === 4 ? { corners: r.corners } : null,
        pose: compressPose(r.frames),
        metrics: r.metrics,
        algorithmVersion: ALGORITHM_VERSION,
      });
      if (res.error || !res.id) {
        setSaving(false);
        // Las claves de error con punto («vision.x») se guardan con guion bajo en los textos
        return setError((res.error ?? "generic").replace(".", "_"));
      }
      if (primary) mainId = res.id;
    }
    router.push(`/vision/analysis/${mainId}`);
  };

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {t(`errors.${error}` as "errors.generic")}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("stroke")} htmlFor="v-stroke" hint={t("strokeHint")}>
          <Select id="v-stroke" value={chosen} onChange={(e) => changeStroke(e.target.value as Stroke | "")} disabled={saving}>
            <option value="">{t("strokeUnknown")}</option>
            {CATEGORIES.map((c) => (
              <optgroup key={c} label={tc(c)}>
                {guides
                  .filter((g) => g.category === c)
                  .map((g) => (
                    <option key={g.stroke} value={g.stroke}>
                      {ts(g.stroke as "derecha")}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label={t("title")} htmlFor="v-title">
          <Input id="v-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} disabled={saving} />
        </Field>
        {!chosen ? (
          <Field label={t("view")} htmlFor="v-view" hint={t("viewHintAuto")}>
            <Select
              id="v-view"
              value={autoView}
              onChange={(e) => {
                setAutoView(e.target.value as CameraView);
                setResults({});
              }}
              disabled={saving}
            >
              {VIEWS.map((x) => (
                <option key={x} value={x}>
                  {t(`views.${x}`)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>

      <p className="rounded-xl bg-mist p-3 text-sm" data-testid="vision-take-plan">
        {chosen
          ? t("takesPlan", { stroke: ts(chosen as "derecha"), view: t(`views.${mainView}`), n: extraViews.length })
          : t("takesAuto")}
      </p>

      <Take key={`main-${mainView}-${chosen}`} view={mainView} required detect={!chosen} disabled={saving} onResult={setResult("main")} />

      {!chosen && main ? (
        <div className="space-y-3 rounded-2xl bg-white p-5 shadow-sm" data-testid="vision-detection">
          <h2 className="text-lg font-bold">{t("detectedTitle")}</h2>
          {detection?.stroke ? (
            <p>
              {t("detected", { stroke: ts(detection.stroke as "derecha"), n: Math.round(detection.confidence * 100) })}
            </p>
          ) : (
            <p>{t(`detectFail.${detection?.reason ?? "few_frames"}` as "detectFail.no_swing")}</p>
          )}
          <p className="text-xs text-muted">{t("detectedNote")}</p>
          <Field label={detection?.stroke ? t("correct") : t("chooseStroke")} htmlFor="v-correct">
            <Select id="v-correct" value={correction} onChange={(e) => {
                setCorrection(e.target.value as Stroke | "");
                setResults((prev) => ({ main: prev.main ?? null }));
              }} disabled={saving}>
              <option value="">{detection?.stroke ? t("keepDetected") : t("pickOne")}</option>
              {CATEGORIES.map((c) => (
                <optgroup key={c} label={tc(c)}>
                  {guides
                    .filter((g) => g.category === c)
                    .map((g) => (
                      <option key={g.stroke} value={g.stroke}>
                        {ts(g.stroke as "derecha")}
                        {detection?.candidates.includes(g.stroke) ? ` · ${t("candidate")}` : ""}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}

      {finalStroke && (chosen || main) && extraViews.length ? (
        <div className="space-y-3">
          <h2 className="text-lg font-bold">{t("optionalTitle")}</h2>
          <p className="text-sm text-muted">{t("optionalHelp")}</p>
          {extraViews.map((v) => (
            <Take key={`${finalStroke}-${v}`} view={v} required={false} detect={false} disabled={saving} onResult={setResult(v)} />
          ))}
        </div>
      ) : null}

      {main ? (
        <div className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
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
          <p className="text-sm font-semibold">{t("saveQuestion")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.primary} onClick={() => save(true)} disabled={saving}>
              {saving ? t("saving") : t("saveGlobal")}
            </button>
            <button type="button" className={buttonClass.secondary} onClick={() => save(false)} disabled={saving}>
              {t("saveDraft")}
            </button>
          </div>
          <p className="text-xs text-muted">{t("saveHelp")}</p>
        </div>
      ) : null}
    </div>
  );
}

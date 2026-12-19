"use client";

/**
 * GNOHUB Vision · analizador en el propio dispositivo.
 * El vídeo NO sale del móvil salvo que el jugador decida guardarlo: aquí se
 * extrae el esqueleto (MediaPipe Pose, Apache 2.0), se calculan las métricas
 * con @playnex/core y al servidor solo se envían esos datos.
 *
 * Flujo: un único botón «Analiza tu golpe» para adjuntar el vídeo (da igual el ángulo).
 *  1. Movimiento: dónde y cuándo está el golpe (diferencia entre fotogramas).
 *  2. Cuerpo: en ese tramo y esa zona (recortada), el detector de postura preciso (heavy) busca las
 *     articulaciones a 30 fotogramas por segundo. Si no se ve al jugador o falta alguna articulación
 *     clave, el vídeo no es válido y se pide repetirlo (sin evaluación).
 *  3. GNOHUB identifica el golpe viendo la cámara lenta (el jugador puede corregirlo).
 */
import {
  ALGORITHM_VERSION,
  checkBody,
  compressPose,
  guessView,
  motionBox,
  motionWindow,
  overheadContact,
  smoothFrames,
  strokeSide,
  withSide,
  type JointGroup,
  checkStroke,
  viewOfPerspective,
  type Laterality,
  type StrokeCheck,
  computeMetrics,
  contactMetricsAll,
  detectStroke,
  findContacts,
  mergeTakeMetrics,
  phaseMetrics,
  VIEW_WEIGHT,
  levelFromLine,
  qualityReport,
  swingMetrics,
  timeline,
  type Calibration,
  type CameraView,
  type Contact,
  type Metric,
  type PoseFrame,
  type QualityReport,
  type SecondSummary,
  type Stroke,
  type StrokeDetection,
  type StrokeGuide,
  planFrames,
} from "@playnex/core";
import { useTranslations } from "next-intl";
import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from "react";
import { saveAnalysis } from "@/app/actions/vision";
import { emptySetup, resolveSetup, StrokeSetup, type EngineSpec, type SetupProfile, type SetupValue } from "@/components/vision/stroke-setup";
import { buttonClass, Field, Input, Select } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

const MP_VERSION = "0.10.14";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
// El detector de postura más preciso de MediaPipe (heavy); si el móvil no puede, el completo y el ligero
const MODEL_URLS = [
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task",
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
];
/** Fotogramas por segundo del detector de postura en el tramo del golpe. */
const POSE_FPS = 30;
/** Rejilla para localizar el movimiento. */
const GRID = 12;
/** Fotogramas analizados por cada segundo de vídeo. */
const SAMPLE_FPS = 10;
const MAX_SECONDS = 300;
const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
/** Un único vídeo, sin elegir ángulo: el ángulo (de lado, de frente o desde atrás) se deduce solo. */
const MAIN = "main";

export type GuideSummary = Pick<StrokeGuide, "stroke" | "category">;

type TakeResult = {
  view: CameraView;
  file: File;
  frames: PoseFrame[];
  quality: QualityReport;
  metrics: Metric[];
  contacts: Contact[];
  /** Golpe representativo (el más rápido): su posición se dibuja en 3D. */
  contact: Contact | null;
  detection: StrokeDetection;
  pose3d: number[][] | null;
  /** Foto del momento del golpe (fotograma del impacto con el esqueleto encima). */
  impactJpeg: Blob | null;
  /** Primera hoja de fotogramas para la IA (hasta 12). */
  keyframesJpeg: Blob | null;
  /** Hojas siguientes (si hay más de 12 fotogramas). */
  slowJpegs: Blob[];
  /** Fotogramas enviados y tiempos (Debug Lab). */
  frameStats: FrameStats | null;
  /** Todos los golpes que se han encontrado en el vídeo (para elegir el bueno). */
  allContacts: Contact[];
  timeline: SecondSummary[];
  corners: { x: number; y: number }[];
  duration: number;
  width: number;
  height: number;
};

/**
 * Foto del momento del golpe: el fotograma del vídeo con el esqueleto encima, enderezada igual que
 * el análisis (máx. 720 px de ancho, JPEG).
 */
async function snapshot(v: HTMLVideoElement, lm: { x: number; y: number; v: number }[] | null, degrees = 0): Promise<Blob | null> {
  const scale = Math.min(1, 720 / (v.videoWidth || 720));
  const w = Math.round((v.videoWidth || 720) * scale);
  const h = Math.round((v.videoHeight || 405) * scale);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  // La foto se endereza igual que el análisis, para que el esqueleto y la trayectoria cuadren
  ctx.fillStyle = "#0a1f24";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(v, -w / 2, -h / 2, w, h);
  ctx.restore();
  if (lm) {
    ctx.lineWidth = Math.max(2, w / 200);
    ctx.strokeStyle = "#5eea9a";
    for (const [a, b] of BONES) {
      const p = lm[a];
      const q = lm[b];
      if (!p || !q || p.v < 0.5 || q.v < 0.5) continue;
      ctx.beginPath();
      ctx.moveTo(p.x * w, p.y * h);
      ctx.lineTo(q.x * w, q.y * h);
      ctx.stroke();
    }
  }
  return new Promise((resolve) => c.toBlob((b) => resolve(b), "image/jpeg", 0.82));
}

/** Hojas para la IA: hasta 12 fotogramas por hoja (4 × 3), celdas de 280 px. */
const SHEET_COLS = 4;
const SHEET_ROWS = 3;
/** Las hojas se generan con fotogramas del vídeo a 30 FPS (lo que muestrea el análisis del cuerpo). */
const SHEET_FPS = 30;

/** Estadísticas de los fotogramas enviados (para el Debug Lab). */
export type FrameStats = { duration: number; fps: number; originals: number; planned: number; sent: number; duplicates: number; labels: string[]; ms: number };

/**
 * Fotogramas para la IA: solo ORIGINALES, sin repetir, entre 16 y 24 en un golpe corto (todos si
 * el vídeo tiene menos), más seguidos alrededor del impacto y cubriendo de la preparación a la
 * recuperación (planFrames). Si dos fotogramas salen idénticos (vídeo con menos FPS), se quita el
 * repetido. Cada fotograma lleva su tiempo respecto al impacto; el del impacto, en verde.
 */
async function strokeSheets(
  v: HTMLVideoElement,
  t: number,
  duration: number,
  degrees: number,
  seekTo: (v: HTMLVideoElement, time: number) => Promise<void>,
): Promise<{ sheets: Blob[]; stats: FrameStats }> {
  const t0 = performance.now();
  const plan = planFrames({ duration, fps: SHEET_FPS, impactT: t });
  const cw = 280;
  const ch = Math.round(cw * ((v.videoHeight || 405) / (v.videoWidth || 720)));
  const cells: { canvas: HTMLCanvasElement; label: string; impact: boolean }[] = [];
  let prevSig = "";
  let duplicates = 0;
  for (const f of plan.frames) {
    // A mitad del fotograma original, para no caer en el anterior por redondeo
    await seekTo(v, Math.min(Math.max(0, duration - 0.001), (f.index + 0.5) / plan.fps));
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext("2d");
    if (!ctx) continue;
    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((degrees * Math.PI) / 180);
    ctx.drawImage(v, -cw / 2, -ch / 2, cw, ch);
    ctx.restore();
    // Huella pequeña del fotograma: si es igual a la del anterior, es un repetido
    const tiny = document.createElement("canvas");
    tiny.width = 16;
    tiny.height = 9;
    const tctx = tiny.getContext("2d");
    let sig = "";
    if (tctx) {
      tctx.drawImage(c, 0, 0, 16, 9);
      const d = tctx.getImageData(0, 0, 16, 9).data;
      for (let i = 0; i < d.length; i += 4) sig += ((d[i]! + d[i + 1]! + d[i + 2]!) >> 4).toString(36);
    }
    if (sig && sig === prevSig && !f.impact) {
      duplicates++;
      continue;
    }
    prevSig = sig;
    cells.push({ canvas: c, label: f.label, impact: f.impact });
  }
  const per = SHEET_COLS * SHEET_ROWS;
  const sheets: Blob[] = [];
  for (let i = 0; i < cells.length; i += per) {
    const part = cells.slice(i, i + per);
    const rows = Math.ceil(part.length / SHEET_COLS);
    const c = document.createElement("canvas");
    c.width = cw * SHEET_COLS;
    c.height = ch * Math.min(SHEET_ROWS, rows);
    const ctx = c.getContext("2d");
    if (!ctx) continue;
    ctx.fillStyle = "#0a1f24";
    ctx.fillRect(0, 0, c.width, c.height);
    for (const [k, cell] of part.entries()) {
      const x = (k % SHEET_COLS) * cw;
      const y = Math.floor(k / SHEET_COLS) * ch;
      ctx.drawImage(cell.canvas, x, y);
      if (cell.impact) {
        ctx.strokeStyle = "#3EF0B0";
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 2, y + 2, cw - 4, ch - 4);
      }
      ctx.font = "bold 13px sans-serif";
      const w = ctx.measureText(cell.label).width + 10;
      ctx.fillStyle = cell.impact ? "#3EF0B0" : "rgba(0,0,0,0.7)";
      ctx.fillRect(x + 4, y + 4, w, 19);
      ctx.fillStyle = cell.impact ? "#0a1f24" : "#ffffff";
      ctx.fillText(cell.label, x + 9, y + 18);
    }
    const b = await new Promise<Blob | null>((resolve) => c.toBlob((bl) => resolve(bl), "image/jpeg", 0.72));
    if (b) sheets.push(b);
  }
  return {
    sheets,
    stats: {
      duration: Math.round(duration * 1000) / 1000,
      fps: plan.fps,
      originals: plan.originals,
      planned: plan.frames.length,
      sent: cells.length,
      duplicates,
      labels: cells.map((c) => c.label),
      ms: Math.round(performance.now() - t0),
    },
  };
}

type TakeHandle = {
  analyze: (onProgress: (p: number) => void) => Promise<TakeResult | null>;
  /** Vuelve a calcular SOLO con el golpe del instante elegido (en segundos). */
  refocus: (t: number) => Promise<TakeResult | null>;
};

/** Una toma: grabar o elegir el vídeo y, si se quiere, calibrar la pista. El análisis lo lanza el padre. */
/** Por qué un vídeo no vale (y hay que repetirlo). */
type Invalid = { kind: "noMotion" | "noPlayer" | "joints"; missing: JointGroup[] };

function Take({
  disabled,
  onChange,
  ref,
}: {
  disabled: boolean;
  onChange: (hasVideo: boolean) => void;
  ref: Ref<TakeHandle>;
}) {
  const t = useTranslations("Vision.analyzer");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [corners, setCorners] = useState<{ x: number; y: number }[]>([]);
  /** Inclinación de la toma en grados (la cuadrícula se gira hasta coincidir con las líneas de la pista). */
  const [tilt, setTilt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<Invalid | null>(null);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) return setError("notVideo");
    if (url) URL.revokeObjectURL(url);
    setError(null);
    setInvalid(null);
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setCorners([]);
    setTilt(0);
    onChange(true);
  };
  const remove = () => {
    if (url) URL.revokeObjectURL(url);
    setFile(null);
    setUrl(null);
    setCorners([]);
    setInvalid(null);
    onChange(false);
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
      ctx.strokeStyle = "#5eea9a";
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
    ctx.fillStyle = "#0c7a47";
    ctx.strokeStyle = "#ffffff";
    corners.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p.x * c.width, p.y * c.height, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 11px sans-serif";
      ctx.fillText(String(i + 1), p.x * c.width - 3, p.y * c.height + 4);
      ctx.fillStyle = "#0c7a47";
    });
  };

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corners, tilt]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!calibrating) return;
    const r = e.currentTarget.getBoundingClientRect();
    const next = [...corners, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }];
    setCorners(next);
    if (next.length === 4) {
      setCalibrating(false);
      // La línea de las esquinas 1 y 2 es el fondo de la pista: debe quedar horizontal
      const v = videoRef.current;
      if (v?.videoWidth) setTilt(-levelFromLine(next[0]!, next[1]!, v.videoWidth, v.videoHeight));
    }
  };

  const seek = (v: HTMLVideoElement, time: number) =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        v.removeEventListener("seeked", done);
        clearTimeout(timer);
        resolve();
      };
      v.addEventListener("seeked", done);
      // Por si el navegador no avisa (mismo instante), no se queda esperando
      timer = setTimeout(done, 1500);
      v.currentTime = time;
    });

  /** Lo último analizado (para volver a calcular con otro golpe sin repetir la lectura del vídeo). */
  const last = useRef<{
    frames: PoseFrame[];
    world: (number[][] | null)[];
    width: number;
    height: number;
    duration: number;
    fix: number;
    calibration: Calibration | null;
    levelCorners: { x: number; y: number }[];
    allContacts: Contact[];
    view: CameraView;
  } | null>(null);

  /** Medidas, fotos y resumen con los golpes indicados (contact = el golpe principal). */
  const build = async (contacts: Contact[], contact: Contact | null): Promise<TakeResult | null> => {
    const v = videoRef.current;
    const L = last.current;
    if (!v || !file || !L) return null;
    const { frames, world, width, height, duration, fix, calibration, levelCorners, allContacts, view } = L;
    const metrics = [
      ...computeMetrics(frames, { width, height, view, calibration }),
      ...contactMetricsAll(frames, contacts, { width, height, view }),
      // Movimiento del golpe: preparación, velocidad, amplitud, terminación y transferencia del peso
      ...swingMetrics(frames, contacts, width, height),
      // El golpe completo: antes (desplazamiento y preparación), durante (apoyos y peso) y después (terminación y recuperación)
      ...phaseMetrics(frames, contacts, { width, height, view }),
    ];
    let impactJpeg: Blob | null = null;
    let keyframesJpeg: Blob | null = null;
    let slowJpegs: Blob[] = [];
    let frameStats: FrameStats | null = null;
    if (contact) {
      const out = await strokeSheets(v, contact.t, duration, fix, seek);
      keyframesJpeg = out.sheets[0] ?? null;
      slowJpegs = out.sheets.slice(1);
      frameStats = out.stats;
      await seek(v, contact.t);
      draw(frames[contact.index]?.lm ?? null);
      impactJpeg = await snapshot(v, null, fix); // solo la foto, sin muñeco
    }
    return {
      view,
      file,
      frames,
      quality: qualityReport(frames, width, height, duration),
      metrics,
      contacts,
      contact,
      // Derecha o revés: el lado de la pala visto en 3D según la mano (diestro/zurdo) corrige la detección
      detection: (() => {
        const d = detectStroke(frames, { width, height, calibration });
        const side = contact ? strokeSide(world[contact.index] ?? null, contact.arm) : null;
        return { ...d, stroke: withSide(d.stroke, side) };
      })(),
      pose3d: contact ? (world[contact.index] ?? null) : null,
      impactJpeg,
      keyframesJpeg,
      slowJpegs,
      frameStats,
      allContacts,
      timeline: timeline(frames, contacts, width, height),
      corners: levelCorners,
      duration,
      width,
      height,
    };
  };

  useImperativeHandle(ref, () => ({
    refocus: async (time: number) => {
      const L = last.current;
      if (!L) return null;
      // El fotograma más cercano al instante elegido; la mano que golpea, la del golpe detectado más cercano
      const index = L.frames.reduce((best, f, i) => (Math.abs(f.t - time) < Math.abs(L.frames[best]!.t - time) ? i : best), 0);
      const near = L.allContacts.reduce<Contact | null>((a, b) => (!a || Math.abs(b.t - time) < Math.abs(a.t - time) ? b : a), null);
      const c: Contact = { index, t: L.frames[index]!.t, arm: near?.arm ?? "right", peakSpeed: near?.peakSpeed ?? 0 };
      return build([c], c);
    },
    analyze: async (onProgress) => {
      const v = videoRef.current;
      if (!v || !file) return null;
      setError(null);
      setInvalid(null);
      try {
        // Que el vídeo esté listo para leerlo. En iPhone/Safari el vídeo no carga sus imágenes hasta que
        // se reproduce: se reproduce un instante (sin sonido) y se para. Nunca se espera sin límite.
        const waitFor = (ev: string, ms: number) =>
          new Promise<void>((r) => {
            const t0 = setTimeout(r, ms);
            v.addEventListener(ev, () => (clearTimeout(t0), r()), { once: true });
          });
        if (v.readyState < 1) {
          v.load();
          await waitFor("loadedmetadata", 10000);
        }
        if (v.readyState < 2) {
          await v.play().catch(() => undefined);
          v.pause();
          if (v.readyState < 2) await waitFor("loadeddata", 6000);
        }
        v.pause();
        if (!Number.isFinite(v.duration) || v.duration <= 0 || !v.videoWidth) {
          setError("videoUnreadable");
          return null;
        }
        const duration = Math.min(v.duration, MAX_SECONDS);
        const W = v.videoWidth;
        const H = v.videoHeight;

        // 1. MOVIMIENTO: imagen pequeña, diferencia entre fotogramas, por zonas
        const mfps = duration <= 20 ? SAMPLE_FPS : Math.max(2, 200 / duration);
        const small = document.createElement("canvas");
        small.width = 160;
        small.height = Math.max(1, Math.round((160 * H) / W));
        const sctx = small.getContext("2d", { willReadFrequently: true })!;
        let prev: Uint8ClampedArray | null = null;
        const energy: { t: number; e: number }[] = [];
        const grids: { t: number; g: number[] }[] = [];
        const n = Math.max(2, Math.floor(duration * mfps));
        for (let i = 0; i < n; i++) {
          const time = i / mfps;
          await seek(v, time);
          sctx.drawImage(v, 0, 0, small.width, small.height);
          const d = sctx.getImageData(0, 0, small.width, small.height).data;
          const g = new Array<number>(GRID * GRID).fill(0);
          let moved = 0;
          if (prev) {
            for (let y = 0; y < small.height; y += 2) {
              for (let x = 0; x < small.width; x += 2) {
                const k = (y * small.width + x) * 4;
                const diff = Math.abs(d[k]! - prev[k]!) + Math.abs(d[k + 1]! - prev[k + 1]!) + Math.abs(d[k + 2]! - prev[k + 2]!);
                if (diff > 60) {
                  moved++;
                  g[Math.min(GRID - 1, Math.floor((y / small.height) * GRID)) * GRID + Math.min(GRID - 1, Math.floor((x / small.width) * GRID))]! += 1;
                }
              }
            }
          }
          prev = new Uint8ClampedArray(d);
          energy.push({ t: time, e: moved / ((small.width / 2) * (small.height / 2)) });
          grids.push({ t: time, g });
          if (i % 3 === 0) onProgress(Math.round((i / n) * 25));
        }
        const win = motionWindow(energy, { duration });
        if (!win) {
          setInvalid({ kind: "noMotion", missing: [] });
          return null;
        }
        const acc = new Array<number>(GRID * GRID).fill(0);
        for (const x of grids) if (x.t >= win.start && x.t <= win.end) x.g.forEach((c, i) => (acc[i]! += c));
        const box = motionBox(acc, GRID, GRID);

        // 2. CUERPO: detector preciso, en la zona del jugador (recortada) y a 30 fotogramas por segundo
        onProgress(25);
        const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
        const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
        const make = (delegate: "GPU" | "CPU", modelAssetPath: string) =>
          PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numPoses: 2 });
        // El detector preciso (heavy). Si el móvil no puede con él o tarda demasiado en cargar, se usa el
        // completo (full) y, como último recurso, el ligero: así nunca se queda parada la web.
        const timeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
        let landmarker: Awaited<ReturnType<typeof make>> | null = null;
        for (const url of MODEL_URLS) {
          landmarker = await timeout(make("GPU", url), 60000)
            .catch(() => timeout(make("CPU", url), 60000))
            .catch(() => null);
          if (landmarker) break;
        }
        if (!landmarker) throw new Error("model");
        const sx = box.x * W;
        const sy = box.y * H;
        const sw = box.w * W;
        const sh = box.h * H;
        const scale = Math.min(1, 720 / Math.max(sw, sh)) * Math.max(1, 480 / Math.max(sw, sh));
        const crop = document.createElement("canvas");
        crop.width = Math.max(1, Math.round(sw * scale));
        crop.height = Math.max(1, Math.round(sh * scale));
        const cctx = crop.getContext("2d")!;
        const frames: PoseFrame[] = [];
        const world: (number[][] | null)[] = [];
        const total = Math.max(1, Math.floor((win.end - win.start) * POSE_FPS));
        let prevHip: { x: number; y: number } | null = null;
        const bc = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        for (let i = 0; i < total; i++) {
          const time = win.start + i / POSE_FPS;
          await seek(v, time);
          cctx.drawImage(v, sx, sy, sw, sh, 0, 0, crop.width, crop.height);
          const res = landmarker.detectForVideo(crop, Math.round(time * 1000) + 1);
          // De la zona recortada a la imagen completa
          const poses = (res.landmarks ?? []).map((pose) => pose.map((q) => ({ x: (sx + q.x * sw) / W, y: (sy + q.y * sh) / H, v: q.visibility ?? 0 })));
          // Si hay más de una persona: la que sigue al jugador (cerca del fotograma anterior) o la del centro del movimiento
          let idx = -1;
          let bestD = Infinity;
          poses.forEach((pose, k) => {
            const hip = { x: (pose[23]!.x + pose[24]!.x) / 2, y: (pose[23]!.y + pose[24]!.y) / 2 };
            const ref = prevHip ?? bc;
            const dd = Math.hypot(hip.x - ref.x, hip.y - ref.y);
            if (dd < bestD) {
              bestD = dd;
              idx = k;
            }
          });
          const lm = idx >= 0 ? poses[idx]! : null;
          if (lm) prevHip = { x: (lm[23]!.x + lm[24]!.x) / 2, y: (lm[23]!.y + lm[24]!.y) / 2 };
          frames.push({ t: time, lm });
          const wl = idx >= 0 ? res.worldLandmarks?.[idx] : undefined;
          world.push(wl ? wl.map((q, k) => [q.x, q.y, q.z, res.landmarks?.[idx]?.[k]?.visibility ?? 0]) : null);
          if (i % 3 === 0) {
            draw(lm);
            onProgress(25 + Math.round(((i + 1) / total) * 70));
          }
        }
        landmarker.close();
        const smooth = smoothFrames(frames);
        frames.splice(0, frames.length, ...smooth);
        const contacts = findContacts(frames, W, H);
        // Por defecto, el golpe más rápido; si no es el bueno, se elige otro después
        const contact = contacts.length ? contacts.reduce((a, b) => (b.peakSpeed > a.peakSpeed ? b : a)) : null;

        // 3. ¿Vale el vídeo? Se tiene que ver al jugador y sus articulaciones clave
        const body = checkBody(frames, contact);
        if (!body.valid) {
          setInvalid({ kind: body.playerSeen ? "joints" : "noPlayer", missing: body.missing });
          draw(null);
          return null;
        }
        const near = contact ? world.filter((_, i) => Math.abs(frames[i]!.t - contact.t) <= 0.5) : world;
        const view = guessView(near);
        last.current = { frames, world, width: W, height: H, duration, fix: 0, calibration: null, levelCorners: [], allContacts: contacts, view };
        const out = await build(contacts, contact);
        onProgress(100);
        return out;
      } catch {
        setError("analysisFailed");
        return null;
      }
    },
  }));

  return (
    <div className="space-y-3 rounded-2xl border border-ink/10 bg-surface p-4" data-testid="take-main">
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {t(`errors.${error}` as "errors.generic")}
        </p>
      ) : null}
      {invalid ? (
        <div role="alert" className="space-y-1 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800" data-testid="vision-invalid">
          <p className="font-bold">{t("invalid.title")}</p>
          <p>
            {invalid.kind === "joints"
              ? t("invalid.joints", { parts: invalid.missing.map((g) => t(`joints.${g}`)).join(", ") })
              : t(`invalid.${invalid.kind}`)}
          </p>
          <p>{t("invalid.repeat")}</p>
        </div>
      ) : null}
      {!url ? (
        <div className="space-y-2">
          <label className={`${buttonClass.primary} w-full cursor-pointer justify-center py-4 text-base`}>
            {t("analyzeYourStroke")}
            <input type="file" accept="video/*" className="sr-only" onChange={(e) => { const video = e.currentTarget.files?.[0]; e.currentTarget.value = ""; pick(video); }} disabled={disabled} data-testid="vision-file" />
          </label>
          <p className="text-xs text-muted">{t("analyzeHelp")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={videoRef} src={url} className="block w-full" playsInline muted preload="auto" controls={!calibrating && !disabled} onLoadedMetadata={() => draw()} />
            <canvas
              ref={canvasRef}
              onClick={onCanvasClick}
              className={`absolute inset-0 h-full w-full ${calibrating ? "cursor-crosshair" : "pointer-events-none"}`}
              aria-hidden="true"
            />
          </div>
          {/* Sin «enderezar la toma» ni «marcar las esquinas de la pista»: el análisis se centra en el
              golpe (preparación, pasos, desplazamiento, cadena cinética y terminación) */}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} disabled={disabled} onClick={remove}>
              {invalid ? t("otherVideo") : t("removeVideo")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Golpe analizado: la foto del impacto que ha encontrado el análisis. Si no es el golpe bueno, se
 * elige otro de la lista o se mueve el instante del impacto; las medidas se rehacen solo con ese golpe.
 */
function ImpactPicker({ r, busy, onPick }: { r: TakeResult; busy: boolean; onPick: (t: number) => void }) {
  const t = useTranslations("Vision.analyzer");
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!r.impactJpeg) return setSrc(null);
    const u = URL.createObjectURL(r.impactJpeg);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [r.impactJpeg]);
  const nf = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const cur = r.contact?.t ?? null;
  return (
    <div className="space-y-2 rounded-xl bg-mist p-3" data-testid={`impact-picker-${r.view}`}>
      <p className="text-sm font-semibold">{t("impactTitle", { view: t(`views.${r.view}`) })}</p>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={t("impactAlt")} className="w-full max-w-md rounded-lg" />
      ) : (
        <p className="text-sm text-muted">{t("impactNone")}</p>
      )}
      <p className="text-xs text-muted">{t("impactHelp")}</p>
      {r.allContacts.length > 1 ? (
        <div className="flex flex-wrap gap-1.5">
          {r.allContacts.map((c, i) => (
            <button
              key={c.index}
              type="button"
              disabled={busy}
              onClick={() => onPick(c.t)}
              className={`rounded-full px-3 py-1 text-xs font-bold ${cur !== null && Math.abs(c.t - cur) < 0.05 ? "bg-petrol text-brand-ink" : "bg-surface hover:bg-paper"}`}
            >
              {t("hitN", { n: i + 1, s: nf.format(c.t) })}
            </button>
          ))}
        </div>
      ) : null}
      {cur !== null ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" className={buttonClass.secondary} disabled={busy || cur <= 0} onClick={() => onPick(Math.max(0, cur - 0.1))}>
            ← {t("earlier")}
          </button>
          <span className="font-semibold">{t("impactAt", { s: nf.format(cur) })}</span>
          <button type="button" className={buttonClass.secondary} disabled={busy || cur >= r.duration - 0.1} onClick={() => onPick(Math.min(r.duration, cur + 0.1))}>
            {t("later")} →
          </button>
        </div>
      ) : null}
    </div>
  );
}

export type VisionAccount = { plan: string; used: number; free_limit: number; unlimited: boolean };

export function VisionAnalyzer({
  userId,
  guides,
  account,
  profiles = [],
  engine = {},
  defaultLaterality = null,
}: {
  userId: string;
  guides: GuideSummary[];
  account: VisionAccount;
  profiles?: SetupProfile[];
  engine?: Record<string, EngineSpec>;
  defaultLaterality?: Laterality | null;
}) {
  const t = useTranslations("Vision.analyzer");
  const ts = useTranslations("Vision.admin.strokes");
  const router = useRouter();
  const mainRef = useRef<TakeHandle>(null);
  const refs: Record<string, RefObject<TakeHandle | null>> = { [MAIN]: mainRef };
  // Selección previa OBLIGATORIA (golpe, lado, lateralidad, perspectiva): está conectada al motor
  const [setup, setSetup] = useState<SetupValue>(emptySetup(defaultLaterality));
  const plan = resolveSetup(setup, profiles);
  const chosen: Stroke | "" = (plan?.stroke as Stroke | undefined) ?? "";
  /** Si GNOHUB ve incompatibilidad, el jugador confirma su elección o la cambia. */
  const [keepChoice, setKeepChoice] = useState(false);
  const [changedAfterCheck, setChangedAfterCheck] = useState(false);
  const [check, setCheck] = useState<StrokeCheck | null>(null);
  const [has, setHas] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<TakeResult[] | null>(null);
  const [analyzing, setAnalyzing] = useState<{ p: number } | null>(null);
  /** GNOHUB identifica el golpe viendo la cámara lenta. */
  const [ai, setAi] = useState<{ loading: boolean; stroke: Stroke | null; reason: string; alternatives: Stroke[]; verdict: "compatible" | "incompatible" | "unclear" | null; evidence: string[] } | null>(null);
  const [title, setTitle] = useState("");
  const [consentOthers, setConsentOthers] = useState(false);
  const [keepVideo, setKeepVideo] = useState(false);
  const [consentTraining, setConsentTraining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Un único vídeo
  const main = results?.[0] ?? null;
  const [sameStroke, setSameStroke] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const perfRef = useRef<{ analyze_ms: number } | null>(null);
  const [refocusing, setRefocusing] = useState(false);
  /** Rehace las medidas de una toma solo con el golpe del instante elegido. */
  const refocus = async (_view: CameraView, time: number) => {
    setRefocusing(true);
    const nr = await mainRef.current?.refocus(time);
    setRefocusing(false);
    if (nr) {
      setResults([nr]);
      void identify(nr);
    }
  };
  const finalStroke: Stroke | "" = chosen;

  /** GNOHUB mira la cámara lenta y dice qué golpe es (con la mano, el lado y el bote). */
  const identify = async (r: TakeResult, selection = setup) => {
    const selected = resolveSetup(selection, profiles)?.stroke as Stroke | undefined;
    const lat = selection.laterality ?? "right";
    const c0 = r.contact;
    const skeleton = {
      stroke: selected || "",
      laterality: lat,
      hittingArm: c0?.arm ?? null,
      side3d: c0 ? strokeSide(r.pose3d ?? null, lat) : null,
      overheadSeen: c0 ? overheadContact(r.frames[c0.index], lat) : null,
    };
    // Comprobación con el esqueleto (gratis). La comprobación con IA va DENTRO de la evaluación
    // principal (golpe, lateralidad y perspectiva): ya no hay una llamada de pago aparte.
    setCheck(selected ? checkStroke(skeleton) : null);
    setAi(null);
  };
  const source = changedAfterCheck ? "corrected" : "user";
  const blockedByCheck = check?.status === "incompatible" && !keepChoice;
  const count = Object.values(has).filter(Boolean).length;
  const busy = saving || analyzing !== null;

  const onTakeChange = (v: boolean) => {
    perfRef.current = null;
    setError(null);
    setHas({ [MAIN]: v });
    setResults(null);
    setAi(null);
    setCheck(null);
    setKeepChoice(false);
    setChangedAfterCheck(false);
  };

  const analyzeAll = async () => {
    if (!count) return;
    setError(null);
    setResults(null);
    setAi(null);
    setAnalyzing({ p: 0 });
    const tA = performance.now();
    const r = await mainRef.current?.analyze((p) => setAnalyzing({ p }));
    // Tiempo del análisis del cuerpo (MediaPipe y medidas), sin contar la extracción de fotogramas
    perfRef.current = { analyze_ms: Math.round(performance.now() - tA - (r?.frameStats?.ms ?? 0)) };
    setAnalyzing(null);
    // Si el vídeo no vale, la toma ya dice por qué (y que hay que repetirlo): no hay evaluación
    if (!r) return;
    setResults([r]);
    void identify(r);
  };

  // Al adjuntar el vídeo, el análisis empieza solo
  useEffect(() => {
    if (has[MAIN] && !results && !analyzing) void analyzeAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [has[MAIN]]);

  const save = async (inGlobal: boolean) => {
    if (!main || !results) return;
    if (!finalStroke) return setError("vision_stroke_required");
    if (blockedByCheck) return setError("vision_stroke_check");
    if (!consentOthers) return setError("consentOthers");
    if (results.length > 1 && !sameStroke) return setError("sameStroke");
    setSaving(true);
    setError(null);
    const tSave = performance.now();
    const takeGroup = crypto.randomUUID();
    const ordered = [main, ...results.filter((r) => r !== main)];
    // Evaluación conjunta (en la toma principal): media de todas las tomas, con la de lado pesando el doble.
    // Cada toma guarda además sus propias medidas, y el informe muestra su nota por separado.
    const combined = mergeTakeMetrics(
      results.map((r) => r.metrics),
      results.map((r) => VIEW_WEIGHT[r.view] ?? 1),
    );
    let mainId: string | null = null;
    for (const r of ordered) {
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
      const primary = r === main;
      let impactFramePath: string | null = null;
      if (primary && r.impactJpeg) {
        const path = `${userId}/${videoId}.jpg`;
        const { error: fErr } = await createClient().storage.from("vision-frames").upload(path, r.impactJpeg, { contentType: "image/jpeg" });
        if (!fErr) impactFramePath = path;
      }
      let keyframesPath: string | null = null;
      if (primary && r.keyframesJpeg) {
        const path = `${userId}/${videoId}-keys.jpg`;
        const { error: kErr } = await createClient().storage.from("vision-frames").upload(path, r.keyframesJpeg, { contentType: "image/jpeg" });
        if (!kErr) {
          keyframesPath = path;
          // El golpe a cámara lenta, junto a la vista general (mismo nombre con -slow-1, -slow-2…)
          for (const [i, b] of r.slowJpegs.entries()) {
            await createClient().storage.from("vision-frames").upload(`${userId}/${videoId}-slow-${i + 1}.jpg`, b, { contentType: "image/jpeg" });
          }
        }
      }
      const payload: Parameters<typeof saveAnalysis>[0] = {
        impactFramePath,
        keyframesPath,
        evaluationMetrics: primary ? combined : null,
        video: {
          kind: "training",
          // Vista según la perspectiva ELEGIDA (si no, la que deduce el esqueleto)
          cameraView: plan ? viewOfPerspective(plan.perspective) : r.view,
          laterality: setup.laterality,
          perspectiveDeg: plan?.perspective ?? null,
          cameraSide: plan?.cameraSide ?? null,
          strokeCheck: check ? { status: check.status, evidence: check.evidence, agreements: check.agreements, ai: ai?.verdict ?? null, aiEvidence: ai?.evidence ?? [], kept: keepChoice } : null,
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
          strokeConfidence: null,
          takeGroup,
          primary,
          inGlobal,
        },
        pose3d: null,
        contactT: r.contact?.t ?? null,
        contactArm: setup.laterality ?? r.contact?.arm ?? null,
        timeline: r.timeline,
        hits: r.allContacts.length,
        framesAnalyzed: r.quality.frames,
        framesWithPlayer: r.quality.framesWithPlayer,
        quality: r.quality,
        calibration: r.corners.length === 4 ? { corners: r.corners } : null,
        pose: compressPose(r.frames),
        metrics: r.metrics,
        algorithmVersion: ALGORITHM_VERSION,
        perf: primary
          ? {
              video_duration_s: r.frameStats?.duration ?? r.duration,
              fps: r.frameStats?.fps ?? null,
              original_frames: r.frameStats?.originals ?? null,
              planned_frames: r.frameStats?.planned ?? null,
              sent_frames: r.frameStats?.sent ?? null,
              duplicate_frames: r.frameStats?.duplicates ?? null,
              frame_labels: r.frameStats?.labels ?? [],
              frames_ms: r.frameStats?.ms ?? null,
              mediapipe_ms: perfRef.current?.analyze_ms ?? null,
              upload_ms: Math.round(performance.now() - tSave),
            }
          : null,
      };
      const res: { id?: string; error?: string; review?: boolean } = await saveAnalysis(payload);
      if (res.id && res.review) {
        // OpenAI evalúa EN SEGUNDO PLANO: se lanza (tarda unos segundos) y se pasa al informe, que
        // enseña el progreso real. Si el jugador se va, el resultado le espera en su historial.
        setReviewing(true);
        await fetch("/api/ai/visual", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ analysisId: res.id }),
        }).catch(() => null);
        setReviewing(false);
      }
      if (res.error || !res.id) {
        setSaving(false);
        // Las claves de error con punto («vision.x») se guardan con guion bajo en los textos
        return setError((res.error ?? "generic").replace(".", "_"));
      }
      if (primary) mainId = res.id;
    }
    router.push(`/vision/analysis/${mainId}`);
  };

  const left = account.unlimited ? null : Math.max(0, account.free_limit - account.used);
  if (left === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-brand/40 bg-surface p-6 shadow-sm" data-testid="vision-limit">
        <h2 className="text-xl font-black text-petrol">{t("limitTitle")}</h2>
        <p>{t("limitText", { n: account.free_limit })}</p>
        <p className="text-sm text-muted">{t("proSoon")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {t(`errors.${error}` as "errors.generic")}
        </p>
      ) : null}

      {left !== null ? (
        <p className="rounded-xl bg-mist p-3 text-sm" data-testid="vision-plan-counter">
          {t("freeCounter", { left, n: account.free_limit })}
        </p>
      ) : null}

      <StrokeSetup
        value={setup}
        onChange={(v) => {
          // Cambiar la selección después de la comprobación = etiqueta corregida por el jugador
          if (check && (v.profile !== setup.profile || v.side !== setup.side || v.kind !== setup.kind)) {
            setChangedAfterCheck(true);
            setKeepChoice(false);
          }
          setSetup(v);
          if (results?.[0]) void identify(results[0], v);
        }}
        profiles={profiles}
        engine={engine}
        disabled={busy}
      />
      {!plan ? <p className="text-sm text-muted" data-testid="setup-required">{t("setupRequired")}</p> : null}
      <Take ref={mainRef} disabled={busy || !plan} onChange={onTakeChange} />

      <div className="space-y-2" data-testid="vision-analyze">
        {analyzing ? (
          <>
            <div role="progressbar" aria-valuenow={analyzing.p} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-full bg-mist">
              <div className="h-full bg-petrol transition-all" style={{ width: `${analyzing.p}%` }} />
            </div>
            <p className="text-sm text-muted">{analyzing.p < 25 ? t("stageMotion", { p: analyzing.p }) : analyzing.p === 25 ? t("stageModel") : t("stageBody", { p: analyzing.p })}</p>
          </>
        ) : null}
      </div>

      {results ? (
        <div className="space-y-3 rounded-2xl bg-surface p-5 shadow-sm" data-testid="vision-results">
          <h2 className="text-lg font-bold">{t("resultsTitle")}</h2>
          <ul className="space-y-2 text-sm">
            {results.map((r) => (
              <li key={r.view}>
                {t("takeSummaryAuto", { view: t(`views.${r.view}`), hits: r.allContacts.length })}{" "}
                {r.quality.problems.length ? <span className="text-amber-800">· {r.quality.problems.map((p) => t(`problems.${p}`)).join(" ")}</span> : null}
              </li>
            ))}
          </ul>
          {results.map((r) => (
            <ImpactPicker key={`pick-${r.view}`} r={r} busy={busy || refocusing} onPick={(time) => void refocus(r.view, time)} />
          ))}
        </div>
      ) : null}

      {results && chosen ? (
        <div className="space-y-3 rounded-2xl bg-surface p-5 shadow-sm" data-testid="vision-detection">
          <h2 className="text-lg font-bold">{t("checkTitle", { stroke: ts(chosen as "derecha") })}</h2>
          {ai?.loading ? <p className="animate-pulse text-sm text-muted">{t("checking")}</p> : null}
          {check && !ai?.loading ? (
            <div data-testid={`stroke-check-${check.status}`}>
              <p className="font-semibold">{t(`check.${check.status}`)}</p>
              {check.evidence.length ? (
                <ul className="mt-1 text-sm text-muted">
                  {check.evidence.map((e) => (
                    <li key={e}>- {t(`checkEvidence.${e}` as "checkEvidence.arm")}</li>
                  ))}
                  {ai?.verdict === "incompatible"
                    ? ai.evidence.map((e, i) => (
                        <li key={`ai${i}`} className="pl-3">
                          · {e}
                        </li>
                      ))
                    : null}
                </ul>
              ) : null}
              {check.status === "incompatible" ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className={keepChoice ? buttonClass.primary : buttonClass.secondary} onClick={() => setKeepChoice(true)}>
                    {t("keepChoice", { stroke: ts(chosen as "derecha") })}
                  </button>
                  <span className="self-center text-xs text-muted">{t("orChange")}</span>
                </div>
              ) : null}
            </div>
          ) : null}
          <p className="text-xs text-muted">{t("checkNote")}</p>
        </div>
      ) : null}

      {results ? (
        <div className="space-y-3 rounded-2xl bg-surface p-5 shadow-sm">
          <Field label={t("title")} htmlFor="v-title">
            <Input id="v-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} disabled={saving} />
          </Field>
          <div className="space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={consentOthers} onChange={(e) => setConsentOthers(e.target.checked)} className="mt-1 h-4 w-4 accent-petrol" />
              <span>{t("consentOthers")}</span>
            </label>
            {results.length > 1 ? (
              <label className="flex items-start gap-2" data-testid="vision-same-stroke">
                <input type="checkbox" checked={sameStroke} onChange={(e) => setSameStroke(e.target.checked)} className="mt-1 h-4 w-4 accent-petrol" />
                <span className="font-semibold">{t("sameStroke")}</span>
              </label>
            ) : null}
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
              {reviewing ? t("reviewing") : saving ? t("saving") : t("saveGlobal")}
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

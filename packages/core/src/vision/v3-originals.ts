/**
 * GNOHUB V3 · recortes REALES desde el vídeo original (laboratorio de administración, sin IA).
 *
 * Dónde está el original: bucket privado `vision-videos`, ruta `vision_videos.storage_path`
 * (`<usuario>/<vídeo>.<ext>`), solo si el jugador eligió guardarlo. Las reevaluaciones apuntan al
 * mismo vídeo o, si no, a su análisis de origen (`reused_from`), que se sigue hasta encontrarlo.
 *
 * Reglas: los recortes se sacan en el NAVEGADOR del vídeo a resolución nativa; nunca se amplían
 * (solo se reducen hasta el máximo que ve el modelo) y nunca se reescalan las hojas. Si un fotograma
 * no se puede obtener con precisión suficiente, se marca y no se usa.
 */
import { planV3, reserveStroke, type Reservation } from "./cost-guard";
import { FRAME_RULES, seriesOf } from "./frame-resolve";
import { planImages, type ImagePlan } from "./image-plan";
import { V3_TRIAL_CAP_USD } from "./v3-openai";
import type { PoseFrame } from "./metrics";

export type OriginalLink = { analysisId: string; reusedFrom: string | null; videoId: string; storagePath: string | null; ownerId: string; consentTraining: boolean };
export type OriginalFound = { videoId: string; storagePath: string; ownerId: string; consentTraining: boolean; hops: number };

/** Sigue el análisis y, si su vídeo no tiene original, su origen (`reused_from`), como máximo 5 saltos. */
export async function findOriginal(analysisId: string, load: (id: string) => Promise<OriginalLink | null>, maxHops = 5): Promise<OriginalFound | null> {
  const seen = new Set<string>();
  let id: string | null = analysisId;
  for (let hops = 0; id && hops <= maxHops && !seen.has(id); hops++) {
    seen.add(id);
    const l = await load(id);
    if (!l) return null;
    if (l.storagePath) return { videoId: l.videoId, storagePath: l.storagePath, ownerId: l.ownerId, consentTraining: l.consentTraining, hops };
    id = l.reusedFrom;
  }
  return null;
}

/** Privacidad: solo super_admin, y solo si el vídeo es suyo o el jugador consintió su uso para mejorar el sistema. */
export function originalAccess(o: { superAdmin: boolean; callerId: string; found: OriginalFound | null }): { ok: true } | { ok: false; reason: "forbidden" | "no_original" | "no_consent" } {
  if (!o.superAdmin) return { ok: false, reason: "forbidden" };
  if (!o.found) return { ok: false, reason: "no_original" };
  if (o.found.ownerId !== o.callerId && !o.found.consentTraining) return { ok: false, reason: "no_consent" };
  return { ok: true };
}

/** ¿El vídeo cargado (guardado o local) es el del análisis? Dimensiones exactas y duración ± 2 fotogramas. */
export function matchesStored(stored: { w: number; h: number; duration: number }, actual: { w: number; h: number; duration: number }, fps = 30): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  // Exactas: un vídeo girado o recomprimido a otro tamaño no es el mismo para medir recortes
  const sameDims = actual.w === stored.w && actual.h === stored.h;
  if (!sameDims) issues.push(`dimensiones ${actual.w}×${actual.h} ≠ ${stored.w}×${stored.h}`);
  if (!(Number.isFinite(actual.duration) && Math.abs(actual.duration - stored.duration) <= 2 / fps + 0.01)) issues.push(`duración ${Number.isFinite(actual.duration) ? actual.duration.toFixed(3) : "desconocida"} s ≠ ${stored.duration.toFixed(3)} s`);
  return { ok: issues.length === 0, issues };
}

export type CropTarget = { role: string; tAbs: number; box: { x: number; y: number; w: number; h: number }; outW: number; outH: number; tokens: number; playerSeenPx: number | null };
export type CropPlan = { video: { w: number; h: number; duration: number }; impactT: number; fps: number; targets: CropTarget[]; missing: string[]; sheetTokens: number; quality: number };

/** Plan de recortes (en px del vídeo original) con tiempos ABSOLUTOS; mismo cálculo que el flujo V3. */
export function cropPlan(o: { pose: PoseFrame[]; video: { w: number; h: number; duration: number }; impactT: number; hand: "right" | "left"; sheets: { w: number; h: number }[]; fps?: number }): CropPlan {
  const fps = o.fps ?? 30;
  const p: ImagePlan = planImages({ pose: o.pose, videoW: o.video.w, videoH: o.video.h, impactT: o.impactT, hand: o.hand, duration: o.video.duration, overviewSheets: o.sheets, fps });
  return {
    video: o.video,
    impactT: o.impactT,
    fps,
    targets: p.images.map((i) => ({ role: i.role, tAbs: Math.round((o.impactT + i.t) * 1000) / 1000, box: i.box, outW: i.outW, outH: i.outH, tokens: i.tokens, playerSeenPx: i.playerSeenPx })),
    missing: p.missing,
    sheetTokens: p.overviewTokens,
    quality: p.quality,
  };
}

export type Extracted = { role: string; tRequested: number; tObtained: number | null; w: number; h: number; ms: number; adjusted?: boolean; hash?: string | null; excluded?: string | null };
export type CropDiagnosis = {
  ok: boolean;
  crops: (Extracted & { plannedW: number; plannedH: number; tokens: number; dtMs: number | null; relS: number | null; usable: boolean; issue: string | null })[];
  usable: number;
  tokens: { sheets: number; crops: number; total: number };
  estimate: Reservation;
  totalMs: number;
};

/**
 * Diagnóstico verificable: cada recorte debe medir EXACTAMENTE lo planificado (sin ampliar), su
 * fotograma real debe estar a ≤ 42 ms del pedido y, dentro de su serie, ser DISTINTO y posterior al
 * anterior (tiempo real y huella de píxeles). Lo que no cumple se excluye y no cuenta en el coste.
 * Coste actualizado (estimación, no garantía) con hojas + recortes utilizables.
 */
export function diagnoseCrops(plan: CropPlan, got: Extracted[], model = "gpt-6.2-sol", rubricChars = 6800): CropDiagnosis {
  const exactTol = 0.5 / plan.fps + 0.002;
  const last = new Map<string, { t: number; hash: string | null }>();
  const order = plan.targets.map((t, i) => ({ t, i })).sort((a, b) => a.t.tAbs - b.t.tAbs || a.i - b.i);
  const res = new Array<CropDiagnosis["crops"][number]>(plan.targets.length);
  for (const { t, i } of order) {
    const g = got.find((x) => x.role === t.role);
    const base = { plannedW: t.outW, plannedH: t.outH, tokens: t.tokens };
    if (!g) {
      res[i] = { role: t.role, tRequested: t.tAbs, tObtained: null, w: 0, h: 0, ms: 0, ...base, dtMs: null, relS: null, usable: false, issue: "no extraído" };
      continue;
    }
    const dt = g.tObtained === null ? null : Math.abs(g.tObtained - t.tAbs);
    const prev = last.get(seriesOf(t.role));
    const dup = prev && g.tObtained !== null && (g.tObtained <= prev.t + FRAME_RULES.sameTimeS || (g.hash != null && g.hash === prev.hash));
    const issue = g.excluded
      ? g.excluded
      : g.w !== t.outW || g.h !== t.outH
        ? `tamaño ${g.w}×${g.h} ≠ ${t.outW}×${t.outH}`
        : g.w > t.box.w || g.h > t.box.h
          ? "ampliado (no permitido)"
          : dt === null
            ? "tiempo obtenido desconocido"
            : dt > FRAME_RULES.maxDevS + 1e-9
              ? `fotograma a ${Math.round(dt * 1000)} ms del pedido`
              : dup
                ? "repite el fotograma anterior"
                : null;
    if (issue === null) last.set(seriesOf(t.role), { t: g.tObtained!, hash: g.hash ?? null });
    res[i] = { ...g, ...base, adjusted: g.adjusted === true || (dt !== null && dt > exactTol), dtMs: dt === null ? null : Math.round(dt * 1000), relS: g.tObtained === null ? null : Math.round((g.tObtained - plan.impactT) * 1000) / 1000, usable: issue === null, issue };
  }
  const crops = res;
  const cropTok = crops.filter((c) => c.usable).reduce((a, c) => a + c.tokens, 0);
  const estimate = reserveStroke(planV3(model, { imageTokens: plan.sheetTokens + cropTok, observeChars: 1000, rubricChars }), V3_TRIAL_CAP_USD);
  return { ok: crops.every((c) => c.usable), crops, usable: crops.filter((c) => c.usable).length, tokens: { sheets: plan.sheetTokens, crops: cropTok, total: plan.sheetTokens + cropTok }, estimate, totalMs: got.reduce((a, g) => a + g.ms, 0) };
}


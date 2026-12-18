import { cropPlan, decompressPose, findOriginal, originalAccess, type OriginalLink } from "@playnex/core";
import { getPlatformRole, getUser } from "@/lib/auth";
import { jpegSize, sheetPaths } from "@/lib/frames-meta";

/**
 * LABORATORIO V3 · vídeo original para recortes reales (solo super_admin; sin IA, sin gasto, sin escrituras).
 *   POST {analysisId, wantUrl?}
 * Devuelve el PLAN de recortes (cajas en px del original, tiempos absolutos, tamaños) y, si se pide y
 * está permitido, un enlace firmado de 2 minutos al original para extraer los recortes en el navegador.
 * Privacidad: solo vídeos propios o con consentimiento del jugador; el enlace no se registra ni se guarda.
 * Las reevaluaciones usan el original de su análisis de origen (reused_from).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
const SIGNED_URL_SECONDS = 120;

export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return json({ error: "unauthorized" }, 401);
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (role !== "super_admin") return json({ error: "forbidden" }, 403);
  const body = (await req.json().catch(() => ({}))) as { analysisId?: unknown; wantUrl?: unknown };
  if (typeof body.analysisId !== "string" || !UUID.test(body.analysisId)) return json({ error: "invalid" }, 400);

  const { data: a } = await supabase.from("vision_analyses").select("id, video_id, laterality, contact_t, keyframes_path, impact_frame_path, pose").eq("id", body.analysisId).maybeSingle();
  if (!a) return json({ error: "not_found" }, 404);
  const { data: v } = await supabase.from("vision_videos").select("width, height, duration_seconds, laterality, user_id, consent_training").eq("id", a.video_id).maybeSingle();
  if (!v) return json({ error: "not_found" }, 404);
  if (a.contact_t === null) return json({ error: "no_contact" }, 409);

  const load = async (id: string): Promise<OriginalLink | null> => {
    const { data } = await supabase.from("vision_analyses").select("id, reused_from, video_id, vision_videos(storage_path, user_id, consent_training)").eq("id", id).maybeSingle();
    if (!data) return null;
    const vv = data.vision_videos as unknown as { storage_path: string | null; user_id: string; consent_training: boolean } | null;
    return { analysisId: data.id as string, reusedFrom: (data.reused_from as string | null) ?? null, videoId: data.video_id as string, storagePath: vv?.storage_path ?? null, ownerId: vv?.user_id ?? "", consentTraining: vv?.consent_training === true };
  };
  const found = await findOriginal(a.id as string, load);
  const access = originalAccess({ superAdmin: true, callerId: user.id, found });

  const sheets: { w: number; h: number }[] = [];
  for (const p of sheetPaths(a.keyframes_path as string | null)) {
    const { data } = await supabase.storage.from("vision-frames").download(p);
    const s = data ? jpegSize(new Uint8Array(await data.arrayBuffer())) : null;
    if (s) sheets.push(s);
  }
  const lat = a.laterality ?? v.laterality;
  const plan = cropPlan({
    pose: decompressPose(a.pose as { t: number; p: number[] | null }[] | null),
    video: { w: Number(v.width), h: Number(v.height), duration: Number(v.duration_seconds) || 0 },
    impactT: Number(a.contact_t),
    hand: lat === "left" ? "left" : "right",
    sheets,
  });

  let url: string | null = null;
  if (access.ok && body.wantUrl === true && found) {
    const { data: signed } = await supabase.storage.from("vision-videos").createSignedUrl(found.storagePath, SIGNED_URL_SECONDS);
    url = signed?.signedUrl ?? null;
  }
  // Imagen del impacto guardada (para comprobar que un vídeo LOCAL es el de este análisis): misma privacidad
  let impactUrl: string | null = null;
  const consentOk = v.user_id === user.id || v.consent_training === true;
  if (consentOk && typeof a.impact_frame_path === "string") {
    const { data: s } = await supabase.storage.from("vision-frames").createSignedUrl(a.impact_frame_path, 60);
    impactUrl = s?.signedUrl ?? null;
  }
  return json({
    impactUrl,
    plan,
    original: access.ok ? { available: true, fromSource: (found?.hops ?? 0) > 0 } : { available: false, reason: access.reason },
    url,
    expiresInSeconds: url ? SIGNED_URL_SECONDS : null,
  });
}

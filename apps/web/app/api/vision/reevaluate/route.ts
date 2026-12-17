import { getUser } from "@/lib/auth";
import { applyCorrection, estimateCorrection, type Changes } from "@/lib/vision-correct";

/**
 * Corregir datos de un análisis (golpe, mano dominante, perspectiva) o volver a evaluarlo,
 * reutilizando vídeo, esqueleto, fotogramas y mediciones. El análisis original se conserva.
 *   POST { action: "estimate", analysisId, changes } → qué se reutiliza y coste estimado (NO gasta).
 *   POST { action: "confirm", confirmed: true, analysisId, changes } → nuevo análisis y su
 *        evaluación (petición de pago). Repetirla no crea otro.
 */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { action?: string; analysisId?: string; changes?: Record<string, unknown>; confirmed?: boolean } | null;
  const id = body?.analysisId ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "bad_request" }, { status: 400 });
  const c = body?.changes ?? {};
  const want: Partial<Changes> = {};
  if (typeof c.stroke === "string" && c.stroke) want.stroke = c.stroke;
  if ("laterality" in c) want.laterality = c.laterality === "right" || c.laterality === "left" ? c.laterality : null;
  if ("perspectiveDeg" in c) want.perspectiveDeg = c.perspectiveDeg === null || c.perspectiveDeg === "" ? null : (Number(c.perspectiveDeg) as Changes["perspectiveDeg"]);
  const headers = { "cache-control": "no-store" };
  if (body?.action === "estimate") {
    const e = await estimateCorrection(supabase, user.id, id, want);
    if (!e.ok) return Response.json(e, { status: 409, headers });
    // El coste en USD solo lo ve el equipo; el jugador ve la confirmación
    return Response.json(e.staff ? e : { ...e, max: null, probable: null, tokens: null, model: null }, { headers });
  }
  if (body?.action === "confirm" && body.confirmed === true) {
    const r = await applyCorrection(supabase, user.id, id, want);
    return Response.json(r, { status: r.ok ? 200 : 409, headers });
  }
  return Response.json({ error: "bad_request" }, { status: 400 });
}

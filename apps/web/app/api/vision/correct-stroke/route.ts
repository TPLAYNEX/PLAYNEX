import { getUser } from "@/lib/auth";
import { applyCorrection, estimateCorrection } from "@/lib/vision-correct";

/**
 * Corrección del golpe de un análisis, reutilizando vídeo, esqueleto, fotogramas y mediciones.
 *   POST { action: "estimate", analysisId, stroke } → coste estimado y qué se reutiliza (NO gasta).
 *   POST { action: "confirm", confirmed: true, analysisId, stroke } → crea el análisis corregido y
 *        lanza su evaluación (petición de pago). Repetirla no crea otra.
 */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { action?: string; analysisId?: string; stroke?: string; confirmed?: boolean } | null;
  const id = body?.analysisId ?? "";
  const stroke = String(body?.stroke ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[a-z_]{2,40}$/.test(stroke)) return Response.json({ error: "bad_request" }, { status: 400 });
  const headers = { "cache-control": "no-store" };
  if (body?.action === "estimate") {
    const e = await estimateCorrection(supabase, user.id, id, stroke);
    if (!e.ok) return Response.json(e, { status: 409, headers });
    // El coste en USD solo lo ve el equipo; el jugador ve la confirmación
    return Response.json(e.staff ? e : { ...e, max: null, probable: null, tokens: null, model: null }, { headers });
  }
  if (body?.action === "confirm" && body.confirmed === true) {
    const r = await applyCorrection(supabase, user.id, id, stroke);
    return Response.json(r, { status: r.ok ? 200 : 409, headers });
  }
  return Response.json({ error: "bad_request" }, { status: 400 });
}

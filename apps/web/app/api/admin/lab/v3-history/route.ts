import { buildHistory, type RunRow } from "@playnex/core";
import { getPlatformRole, getUser } from "@/lib/auth";

/**
 * LABORATORIO V3 · historial y saldo de un análisis (SOLO LECTURA, gratis, solo super_admin).
 *   GET ?analysisId=…
 * Lee con la sesión del administrador (RLS). Devuelve fechas, estado, coste registrado y reservado,
 * nota y desglose por apartado si existen, autorizaciones y saldo PRUDENTE (golpe y conjunto).
 * Nunca devuelve imágenes, textos del modelo, claves ni identificadores de personas. No escribe nada.
 */
const H = { "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers: H });
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (role !== "super_admin") return Response.json({ error: "forbidden" }, { status: 403, headers: H });
  const id = new URL(req.url).searchParams.get("analysisId") ?? "";
  if (!UUID.test(id)) return Response.json({ error: "invalid" }, { status: 400, headers: H });

  const [stroke, all, auths] = await Promise.all([
    supabase.from("vision_lab_v3_runs").select("id, created_at, completed_at, status, cost_usd, planned_worst_usd, model, error, result").eq("analysis_id", id).order("created_at", { ascending: false }).limit(50),
    supabase.from("vision_lab_v3_runs").select("status, cost_usd, planned_worst_usd, costModel:result->>costModel"),
    supabase.from("vision_lab_v3_authorizations").select("created_at, valid_until, used_at, max_usd_per_stroke").eq("analysis_id", id).order("created_at", { ascending: false }).limit(20),
  ]);
  // Si algo no se puede leer, no se inventa un saldo
  if (stroke.error || all.error || auths.error) return Response.json({ error: "read_failed" }, { status: 500, headers: H });
  const now = new Date();
  const history = buildHistory((stroke.data ?? []) as RunRow[], (all.data ?? []) as RunRow[], now);
  const authorizations = ((auths.data ?? []) as { created_at: string; valid_until: string; used_at: string | null; max_usd_per_stroke: number }[]).map((a) => ({
    createdAt: a.created_at,
    validUntil: a.valid_until,
    usedAt: a.used_at,
    maxUsd: Number(a.max_usd_per_stroke),
    state: a.used_at ? "used" : new Date(a.valid_until) > now ? "valid" : "expired",
  }));
  return Response.json({ ...history, authorizations }, { headers: H });
}

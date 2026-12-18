import { handleV3SolRun } from "@playnex/core";
import { getPlatformRole, getUser } from "@/lib/auth";
import { v3PaidEnabled, v3SolDeps } from "@/lib/v3-sol-deps";

/**
 * LABORATORIO V3 · evaluación REAL con Sol (prueba ciega). Bloqueada por defecto:
 *   GET  → estado (interruptor del servidor y autorización pendiente del análisis), sin gasto.
 *   POST {analysisId, confirmed:true, crops} → solo con interruptor, super_admin, consentimiento,
 *        imágenes válidas, autorización de un solo uso y coste ≤ 0,19 USD por ejecución. Ver handleV3SolRun.
 */
const H = { "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers: H });
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (!role) return Response.json({ error: "forbidden" }, { status: 403, headers: H });
  const id = new URL(req.url).searchParams.get("analysisId") ?? "";
  let authorization: { until: string; maxUsd: number } | null = null;
  if (UUID.test(id)) {
    const { data } = await supabase.from("vision_lab_v3_authorizations").select("valid_until, max_usd_per_stroke").eq("analysis_id", id).is("used_at", null).gt("valid_until", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    authorization = data ? { until: data.valid_until as string, maxUsd: Number(data.max_usd_per_stroke) } : null;
  }
  return Response.json({ enabled: v3PaidEnabled(), superAdmin: role === "super_admin", authorization }, { headers: H });
}

export async function POST(req: Request) {
  const deps = await v3SolDeps();
  if (!deps) return Response.json({ error: "unauthorized" }, { status: 401, headers: H });
  const body = await req.json().catch(() => ({}));
  const out = await handleV3SolRun(body, deps);
  return Response.json(out.body, { status: out.status, headers: H });
}

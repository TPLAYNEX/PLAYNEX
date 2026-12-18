import { getPlatformRole, getUser } from "@/lib/auth";
import { authorizationDraft } from "@/lib/v3-sol-deps";

/**
 * LABORATORIO V3 · crea una autorización de UN SOLO USO para un análisis (solo super_admin; la base de
 * datos lo vuelve a exigir). Siempre Sol con su tarifa registrada, tope 0,19 USD y validez de 24 h. Sirve también para
 * RENOVAR: crea una nueva (la más reciente es la que se usa); la anterior no se modifica.
 * No llama a ninguna IA ni gasta: solo deja constancia del permiso explícito.
 */
const H = { "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers: H });
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (role !== "super_admin") return Response.json({ error: "forbidden" }, { status: 403, headers: H });
  const body = (await req.json().catch(() => ({}))) as { analysisId?: unknown; confirmed?: unknown };
  if (typeof body.analysisId !== "string" || !UUID.test(body.analysisId)) return Response.json({ error: "invalid" }, { status: 400, headers: H });
  if (body.confirmed !== true) return Response.json({ error: "confirm_required" }, { status: 400, headers: H });
  const { data, error } = await supabase.from("vision_lab_v3_authorizations").insert({ analysis_id: body.analysisId, ...authorizationDraft() }).select("id, valid_until").single();
  if (error || !data) return Response.json({ error: "not_created" }, { status: 400, headers: H });
  return Response.json({ ok: true, until: data.valid_until }, { headers: H });
}

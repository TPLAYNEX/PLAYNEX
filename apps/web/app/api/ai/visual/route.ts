import { getUser } from "@/lib/auth";
import { pollJob, startJob } from "@/lib/vision-job";

/**
 * Evaluación con OpenAI en SEGUNDO PLANO.
 *   POST { analysisId } → lanza la evaluación (vuelve en unos segundos, sin esperar a OpenAI).
 *   GET ?id=…           → estado del trabajo; si OpenAI ha terminado, guarda el resultado.
 * Un trabajo por análisis: repetir la petición no vuelve a cobrar.
 */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { analysisId?: string } | null;
  const id = body?.analysisId ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "bad_request" }, { status: 400 });
  return Response.json(await startJob(supabase, user.id, id), { headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "bad_request" }, { status: 400 });
  return Response.json(await pollJob(supabase, user.id, id), { headers: { "cache-control": "no-store" } });
}

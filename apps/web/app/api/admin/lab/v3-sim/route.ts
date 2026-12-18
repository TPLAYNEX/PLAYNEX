import { decompressPose, memoryStore, runV3, simulatedEvaluator, sideOfStroke, type V3Input } from "@playnex/core";
import { getPlatformRole, getUser } from "@/lib/auth";
import { jpegSize, sheetPaths } from "@/lib/frames-meta";

/**
 * LABORATORIO V3 · SIMULACIÓN SIN COSTE (solo administración).
 *   POST {analysisId, model?, level?, clarity?, scenario?}
 * Recorre el flujo V3 completo con los DATOS GUARDADOS de un análisis (vídeo, esqueleto, instante
 * del impacto, hojas de fotogramas) y un evaluador SIMULADO. No importa el módulo de OpenAI, no
 * llama a ningún servicio de pago, no escribe nada y no toca evaluaciones ni puntuaciones: solo
 * devuelve el plan de imágenes, la reserva del peor caso, el coste agregado previsto y el resultado
 * marcado como simulación (la nota sale del escenario elegido, no del vídeo).
 */
const UUID = /^[0-9a-f-]{36}$/i;
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });
const MODELS = ["gpt-6.2-sol", "gpt-6.3-astra"] as const;
// Un almacén por proceso: dos peticiones iguales a la vez comparten trabajo; se reutiliza solo con la misma clave
const store = memoryStore();

export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return json({ error: "unauthorized" }, 401);
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (!role) return json({ error: "forbidden" }, 403);
  const body = (await req.json().catch(() => ({}))) as { analysisId?: string; model?: string; level?: number; clarity?: number; scenario?: string };
  if (!body.analysisId || !UUID.test(body.analysisId)) return json({ error: "invalid" }, 400);
  const model = (MODELS as readonly string[]).includes(body.model ?? "") ? (body.model as string) : "gpt-6.2-sol";
  const level = Math.min(10, Math.max(0, Math.round(Number(body.level ?? 7))));
  const clarity = Math.min(1, Math.max(0, Number(body.clarity ?? 0.8)));
  const scenario = body.scenario === "impact_hidden" || body.scenario === "weak_evidence" ? body.scenario : "normal";

  // Lectura con la sesión del administrador (RLS); nada se escribe
  const { data: a } = await supabase.from("vision_analyses").select("id, video_id, stroke, laterality, perspective_deg, contact_t, keyframes_path, pose").eq("id", body.analysisId).maybeSingle();
  if (!a) return json({ error: "not_found" }, 404);
  const { data: v } = await supabase.from("vision_videos").select("stroke, laterality, perspective_deg, duration_seconds, width, height").eq("id", a.video_id).maybeSingle();
  if (!v) return json({ error: "not_found" }, 404);
  const stroke = (a.stroke as string | null) ?? (v.stroke as string);
  if (!sideOfStroke(stroke)) return json({ error: "no_side" }, 400);
  if (a.contact_t === null) return json({ error: "no_contact" }, 400);

  const sheets: { w: number; h: number }[] = [];
  for (const p of sheetPaths(a.keyframes_path as string | null)) {
    const { data } = await supabase.storage.from("vision-frames").download(p);
    const s = data ? jpegSize(new Uint8Array(await data.arrayBuffer())) : null;
    if (s) sheets.push(s);
  }
  const hand = (a.laterality ?? v.laterality) === "left" ? "left" : "right";
  const input: V3Input = {
    analysisId: a.id as string,
    stroke,
    hand,
    perspectiveDeg: (a.perspective_deg ?? v.perspective_deg ?? null) as number | null,
    videoW: Number(v.width),
    videoH: Number(v.height),
    duration: Number(v.duration_seconds) || 0,
    impactT: Number(a.contact_t),
    pose: decompressPose(a.pose as { t: number; p: number[] | null }[] | null),
    overviewSheets: sheets,
    model,
  };
  // spendAllowed: false SIEMPRE. El evaluador simulado no gasta; uno real quedaría bloqueado.
  const result = await runV3(input, simulatedEvaluator({ level, clarity, scenario }), { store, spendAllowed: false });
  return json({ simulated: true, notice: "SIMULACIÓN: no es una evaluación real del vídeo", scenario: { level, clarity, scenario }, result });
}

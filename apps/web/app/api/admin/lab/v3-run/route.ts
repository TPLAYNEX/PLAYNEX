import { handleV3LabRun } from "@playnex/core";
import { v3LabDeps } from "@/lib/v3-lab";

/**
 * LABORATORIO V3 · ejecución real (solo administración; bloqueada por defecto).
 *   POST {action:"check", analysisId}               → preparación, sin llamadas externas ni gasto
 *   POST {action:"run", analysisId, confirmed:true} → solo super_admin y con autorización vigente
 * Del navegador solo se leen action, analysisId y confirmed. Nunca escribe en evaluaciones de jugadores.
 */
export async function POST(req: Request) {
  const deps = await v3LabDeps();
  if (!deps) return Response.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  const body = await req.json().catch(() => ({}));
  const out = await handleV3LabRun(body, deps);
  return Response.json(out.body, { status: out.status, headers: { "cache-control": "no-store" } });
}

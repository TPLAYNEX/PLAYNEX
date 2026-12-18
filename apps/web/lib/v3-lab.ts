import "server-only";

import { openaiResponsesTransport, type AuthorizationRow, type LabRunDeps, type LabRunRow, type StoredSheet } from "@playnex/core";
import { getPlatformRole, getUser } from "@/lib/auth";
import { sheetPaths } from "@/lib/frames-meta";

/**
 * Dependencias REALES de la ruta del laboratorio V3 (la lógica vive en @playnex/core: handleV3LabRun).
 * Todo con la sesión del administrador y RLS: sin service_role. La clave de OpenAI se lee solo aquí,
 * en el servidor, y nunca se devuelve ni se registra. Los permisos de gasto salen de la tabla
 * vision_lab_v3_authorizations (solo super_admin puede crearlos), nunca de la petición.
 */
export async function v3LabDeps(): Promise<LabRunDeps | null> {
  const { supabase, user } = await getUser();
  if (!user) return null;
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (!role) return null;
  return {
    caller: async () => ({ userId: user.id, superAdmin: role === "super_admin" }),
    latestAuthorization: async () => {
      const { data } = await supabase.from("vision_lab_v3_authorizations").select("model, max_usd_per_stroke, price_input, price_output, valid_until, revoked, approved_by, created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
      return (data as AuthorizationRow | null) ?? null;
    },
    loadAnalysis: async (id) => {
      const { data: a } = await supabase.from("vision_analyses").select("id, video_id, stroke, laterality, perspective_deg, contact_t, keyframes_path, pose").eq("id", id).maybeSingle();
      if (!a) return null;
      const { data: v } = await supabase.from("vision_videos").select("stroke, laterality, perspective_deg, duration_seconds, width, height").eq("id", a.video_id).maybeSingle();
      if (!v) return null;
      const sheets: StoredSheet[] = [];
      for (const [i, p] of sheetPaths(a.keyframes_path as string | null).entries()) {
        const { data } = await supabase.storage.from("vision-frames").download(p);
        if (data) sheets.push({ role: i === 0 ? "overview" : "slow", bytes: new Uint8Array(await data.arrayBuffer()) });
      }
      const lat = a.laterality ?? v.laterality;
      return {
        id: a.id as string,
        stroke: ((a.stroke as string | null) ?? (v.stroke as string)) as string,
        laterality: lat === "left" || lat === "right" ? lat : null,
        perspectiveDeg: (a.perspective_deg ?? v.perspective_deg ?? null) as number | null,
        contactT: a.contact_t === null ? null : Number(a.contact_t),
        pose: a.pose,
        video: { w: Number(v.width), h: Number(v.height), duration: Number(v.duration_seconds) || 0 },
        sheets,
      };
    },
    transport: () => (process.env.OPENAI_API_KEY ? openaiResponsesTransport({ fetch: (url, init) => fetch(url, init), apiKey: () => process.env.OPENAI_API_KEY }) : null),
    runs: {
      claim: async (key, analysisId, config) => {
        const { error } = await supabase.from("vision_lab_runs").insert({ analysis_id: analysisId, kind: "v3_eval", idempotency_key: key, config, status: "running" });
        if (!error) return { claimed: true };
        const { data } = await supabase.from("vision_lab_runs").select("status, cost_usd, result, error").eq("idempotency_key", key).maybeSingle();
        // Si no se pudo reservar ni leer, se trata como «en curso»: nunca se ejecuta dos veces
        return { claimed: false, row: (data as LabRunRow | null) ?? { status: "running", cost_usd: 0, result: null, error: "no se pudo reservar" } };
      },
      reclaimBlocked: async (key) => {
        const { data } = await supabase.from("vision_lab_runs").update({ status: "running", error: null, completed_at: null }).eq("idempotency_key", key).eq("status", "failed").eq("cost_usd", 0).like("error", "blocked%").select("id");
        return (data?.length ?? 0) === 1;
      },
      finish: async (key, p) => {
        await supabase.from("vision_lab_runs").update({ status: p.status, cost_usd: p.cost_usd, result: p.result, error: p.error, completed_at: new Date().toISOString() }).eq("idempotency_key", key);
      },
    },
    now: () => new Date(),
  };
}

import "server-only";

import type { LabRunDeps, StoredSheet } from "@playnex/core";
import { getPlatformRole, getUser } from "@/lib/auth";
import { sheetPaths } from "@/lib/frames-meta";

/**
 * Dependencias de la ruta del laboratorio V3 · FASE 1 (solo administración, CERO gasto).
 * - La ejecución de pago está DESACTIVADA en código (paidExecutionEnabled: false), incluso para
 *   super_admin: no hay transporte a ningún proveedor de IA (este archivo no importa ninguno),
 *   no se leen permisos de gasto y no se escribe nada.
 * - Solo se LEEN datos guardados con la sesión del administrador (RLS, sin service_role).
 */
const disabled = async (): Promise<never> => {
  throw new Error("fase 1: ejecución desactivada");
};

export async function v3LabDeps(): Promise<LabRunDeps | null> {
  const { supabase, user } = await getUser();
  if (!user) return null;
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (!role) return null;
  return {
    paidExecutionEnabled: false,
    caller: async () => ({ userId: user.id, superAdmin: role === "super_admin" }),
    latestAuthorization: async () => null,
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
    transport: () => null,
    runs: { claim: disabled, reclaimBlocked: disabled, finish: disabled },
    now: () => new Date(),
  };
}

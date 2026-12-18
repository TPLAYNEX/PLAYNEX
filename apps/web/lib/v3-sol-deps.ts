import "server-only";

import { OPENAI_PRICES, openaiResponsesTransport, V3_COST_MODEL, type SolAuthorization, type SolRunDeps, type StoredSheet } from "@playnex/core";
import { aiConfig, MONTHLY_BUDGET_USD, monthUsage } from "@/lib/ai-openai";
import { getPlatformRole, getUser } from "@/lib/auth";
import { sheetPaths } from "@/lib/frames-meta";
import { labBudget } from "@/lib/lab";

/**
 * Dependencias REALES de la evaluación V3 con Sol (laboratorio). Todo con la sesión del
 * administrador (RLS y funciones con permisos en la base de datos); sin service_role.
 * INTERRUPTOR: solo se activa si la variable de entorno del servidor V3_LAB_PAID_ENABLED vale
 * exactamente "1". Sin ella (lo normal) la ruta responde paid_disabled sin cargar nada.
 * La clave de OpenAI se lee solo aquí y nunca se devuelve ni se registra.
 */
export const v3PaidEnabled = () => process.env.V3_LAB_PAID_ENABLED === "1";

type RunRow = { status: string; cost_usd: number; planned_worst_usd: number; result: { costModel?: string } | null };
/**
 * Gasto prudente de pruebas V3: en curso → su peor caso reservado; terminadas → su coste, y las contadas con el
 * cálculo anterior (sin tarifa de escritura en caché) × 1,25. Si no se puede leer, se bloquea (infinito).
 */
function spentOf(q: { data: unknown; error: unknown }): number {
  if (q.error) return Number.POSITIVE_INFINITY;
  return ((q.data ?? []) as RunRow[]).reduce((sum, r) => sum + (r.status === "running" ? Number(r.planned_worst_usd) : Number(r.cost_usd) * (r.result?.costModel === V3_COST_MODEL ? 1 : 1.25)), 0);
}

export async function v3SolDeps(): Promise<SolRunDeps | null> {
  const { supabase, user } = await getUser();
  if (!user) return null;
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  if (!role) return null;
  return {
    paidExecutionEnabled: v3PaidEnabled(),
    caller: async () => ({ userId: user.id, superAdmin: role === "super_admin" }),
    loadAnalysis: async (id) => {
      const { data: a } = await supabase.from("vision_analyses").select("id, video_id, stroke, laterality, perspective_deg, contact_t, keyframes_path, pose").eq("id", id).maybeSingle();
      if (!a) return null;
      const { data: v } = await supabase.from("vision_videos").select("stroke, laterality, perspective_deg, duration_seconds, width, height, user_id, consent_training").eq("id", a.video_id).maybeSingle();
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
        ownerId: v.user_id as string,
        consentTraining: v.consent_training === true,
      };
    },
    peekAuthorization: async (analysisId) => {
      const { data } = await supabase
        .from("vision_lab_v3_authorizations")
        .select("id, analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until, approved_by")
        .eq("analysis_id", analysisId)
        .is("used_at", null)
        .gt("valid_until", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data) return null;
      const r = data as { id: string; analysis_id: string; model: string; max_usd_per_stroke: number; price_input: number; price_output: number; valid_until: string; approved_by: string };
      const auth: SolAuthorization = { id: r.id, analysisId: r.analysis_id, approved: true, approvedBy: r.approved_by, until: r.valid_until, model: r.model, maxUsdPerStroke: Number(r.max_usd_per_stroke), prices: { input: Number(r.price_input), output: Number(r.price_output) } };
      return auth;
    },
    consumeAuthorization: async (authorizationId, analysisId, plannedWorstUsd) => {
      const { data, error } = await supabase.rpc("lab_v3_consume_authorization", { p_authorization: authorizationId, p_analysis: analysisId, p_planned_worst: Math.round(plannedWorstUsd * 1e6) / 1e6 });
      return !error && typeof data === "string" ? { runId: data } : null;
    },
    finishRun: async (runId, p) => {
      await supabase.rpc("lab_v3_finish_run", { p_run: runId, p_status: p.status, p_cost: p.costUsd, p_result: p.result, p_error: p.error });
      // El gasto cuenta en el presupuesto mensual de IA (ai_calls), sin guardar imágenes ni textos
      if (p.costUsd > 0) {
        const { data: run } = await supabase.from("vision_lab_v3_runs").select("analysis_id, model").eq("id", runId).maybeSingle();
        await supabase
          .from("ai_calls")
          .insert({ user_id: user.id, analysis_id: run?.analysis_id ?? null, task: "lab_v3", model: (run?.model as string) ?? "gpt-6.2-sol", status: p.status === "completed" ? "ok" : "error", error: p.error?.slice(0, 1000) ?? null, cost_usd: p.costUsd, images: 0, latency_ms: 0, request: { run: runId }, response: {} })
          .then(
            () => null,
            () => null,
          );
      }
    },
    budgetRemainingUsd: async () => {
      const month = await monthUsage(supabase).catch(() => ({ cost: Infinity }));
      const lab = await labBudget(supabase).catch(() => ({ remaining: 0, since: new Date().toISOString() }));
      const { data } = await supabase.from("vision_lab_v3_runs").select("status, cost_usd, planned_worst_usd").gte("created_at", lab.since);
      const v3 = ((data ?? []) as { status: string; cost_usd: number; planned_worst_usd: number }[]).reduce((s, r) => s + (r.status === "running" ? Number(r.planned_worst_usd) : 0), 0);
      return Math.max(0, Math.min(MONTHLY_BUDGET_USD - month.cost, lab.remaining - v3));
    },
    previousSpentUsd: async (analysisId) => spentOf(await supabase.from("vision_lab_v3_runs").select("status, cost_usd, planned_worst_usd, result").eq("analysis_id", analysisId)),
    labTotalSpentUsd: async () => spentOf(await supabase.from("vision_lab_v3_runs").select("status, cost_usd, planned_worst_usd, result")),
    previousObservation: async (analysisId, key) => {
      const { data } = await supabase.from("vision_lab_v3_runs").select("result").eq("analysis_id", analysisId).order("created_at", { ascending: false }).limit(10);
      for (const row of (data ?? []) as { result: { observation?: { key?: string; text?: string } | null } | null }[]) {
        const o = row.result?.observation;
        if (o?.key === key && typeof o.text === "string" && o.text) return o.text;
      }
      return null;
    },
    transport: () => {
      const cfg = aiConfig("vision");
      return cfg ? openaiResponsesTransport({ fetch: (url, init) => fetch(url, init), apiKey: () => aiConfig("vision")?.key }) : null;
    },
    now: () => new Date(),
  };
}

/** Datos para crear una autorización de un solo uso (siempre Sol, tarifa registrada, tope 0,172, 24 h). */
export function authorizationDraft() {
  const p = OPENAI_PRICES["gpt-6.2-sol"]!;
  return { model: "gpt-6.2-sol", max_usd_per_stroke: 0.172, price_input: p.input, price_output: p.output, valid_until: new Date(Date.now() + 24 * 3600 * 1000).toISOString() };
}

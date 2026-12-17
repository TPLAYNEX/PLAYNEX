import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { MONTHLY_BUDGET_USD } from "@/lib/ai-openai";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;
type Row = { task: string; status: string; cost_usd: number | string; user_id: string | null; analysis_id: string | null; created_at: string; request: { conversation?: string | null } | null };

/** Tipo de coste de cada llamada. */
export const costCategory = (task: string): "evaluation" | "analysisChat" | "generalChat" | "lab" | "other" =>
  task.startsWith("lab_") || task.startsWith("calibration_") ? "lab" : task === "vision_review" || task === "stroke_check" ? "evaluation" : task === "chat_analysis" ? "analysisChat" : task === "chat_general" || task === "chat" ? "generalChat" : "other";

/**
 * Control económico de la IA (solo administración): consumo de hoy y del mes por tipo, medias por
 * análisis, conversación y usuario, proyección del mes y presupuesto con avisos configurables.
 * Todo sale de ai_calls (coste calculado con los tokens reales de cada llamada).
 */
export async function AiCosts({ supabase, alerts }: { supabase: DB; alerts: number[] }) {
  const t = await getTranslations("AdminAi.costs");
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const { data } = await supabase
    .from("ai_calls")
    .select("task, status, cost_usd, user_id, analysis_id, created_at, request")
    .gte("created_at", monthStart.toISOString())
    .order("created_at", { ascending: false })
    .limit(5000);
  const rows = (data ?? []) as Row[];
  const cost = (r: Row) => Number(r.cost_usd) || 0;
  const sum = (rs: Row[]) => rs.reduce((a, r) => a + cost(r), 0);
  const month = sum(rows);
  const today = sum(rows.filter((r) => Date.parse(r.created_at) >= dayStart.getTime()));
  const cats = ["evaluation", "analysisChat", "generalChat", "lab", "other"] as const;
  const byCat = Object.fromEntries(cats.map((c) => [c, rows.filter((r) => costCategory(r.task) === c)])) as Record<(typeof cats)[number], Row[]>;
  const analyses = new Set(byCat.evaluation.filter((r) => r.task === "vision_review" && r.status === "ok").map((r) => r.analysis_id).filter(Boolean));
  const convs = new Set([...byCat.analysisChat, ...byCat.generalChat].map((r) => r.request?.conversation).filter(Boolean));
  const users = new Set(rows.map((r) => r.user_id).filter(Boolean));
  const dayOfMonth = now.getUTCDate();
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const projection = dayOfMonth ? (month / dayOfMonth) * daysInMonth : month;
  const pct = MONTHLY_BUDGET_USD ? (month / MONTHLY_BUDGET_USD) * 100 : 0;
  const reached = alerts.filter((a) => pct >= a).sort((a, b) => b - a)[0];
  const usd = (n: number) => `${n.toFixed(4)} USD`;

  return (
    <Card data-testid="ai-costs">
      <h2 className="font-bold">{t("title")}</h2>
      {reached !== undefined ? (
        <p className={`mt-2 rounded-xl p-2 text-sm font-semibold ${reached >= 100 ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`} role="alert">
          {t("alert", { pct: Math.round(pct), threshold: reached })}
        </p>
      ) : null}
      <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
        <li>{t("today", { v: usd(today) })}</li>
        <li>{t("month", { v: usd(month), budget: MONTHLY_BUDGET_USD, left: usd(Math.max(0, MONTHLY_BUDGET_USD - month)) })}</li>
        <li>{t("projection", { v: usd(projection) })}</li>
        <li>{t("perUser", { v: usd(users.size ? month / users.size : 0), n: users.size })}</li>
        <li>{t("analyses", { n: analyses.size, avg: usd(analyses.size ? sum(byCat.evaluation) / analyses.size : 0) })}</li>
        <li>{t("conversations", { n: convs.size, avg: usd(convs.size ? (sum(byCat.analysisChat) + sum(byCat.generalChat)) / convs.size : 0), messages: byCat.analysisChat.length + byCat.generalChat.length })}</li>
      </ul>
      <table className="mt-3 w-full text-left text-xs">
        <thead>
          <tr className="border-b border-ink/10">
            <th className="py-1">{t("type")}</th>
            <th>{t("calls")}</th>
            <th>{t("cost")}</th>
          </tr>
        </thead>
        <tbody>
          {cats.map((c) => (
            <tr key={c} className="border-b border-ink/5">
              <td className="py-1">{t(`cat.${c}`)}</td>
              <td>{byCat[c].length}</td>
              <td>{usd(sum(byCat[c]))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

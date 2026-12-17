import { getTranslations } from "next-intl/server";
import { Badge, Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { MONTHLY_BUDGET_USD, monthUsage, verifyConnection } from "@/lib/ai-openai";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

/**
 * Estado REAL de la IA (OpenAI) en producción: comprobación en vivo desde el servidor, proveedor,
 * modelo, consumo del mes, documentos y memoria disponibles para OpenAI y la memoria que usó en el
 * último análisis. Nada se muestra como conectado sin haberlo verificado en esta misma carga.
 */
export async function OpenAiStatus({ supabase, locale }: { supabase: DB; locale: string }) {
  const t = await getTranslations("AdminAi.oa");
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });
  const [conn, month, refs, profiles, knowledge, cfg, chatMem, settings, calls, lastReview] = await Promise.all([
    verifyConnection(),
    monthUsage(supabase).catch(() => null),
    supabase.from("vision_references").select("title, kind, status, is_primary, body").order("slug"),
    supabase.from("vision_stroke_profiles").select("profile_no", { count: "exact", head: true }),
    supabase.from("vision_knowledge").select("id", { count: "exact", head: true }),
    supabase.from("vision_biomech_configs").select("version, provisional").eq("status", "active").maybeSingle(),
    supabase.from("ai_knowledge").select("id", { count: "exact", head: true }).eq("status", "approved"),
    supabase.from("ai_settings").select("key, value").in("key", ["instructions", "vision_instructions"]),
    supabase.from("ai_calls").select("task, model, status, cost_usd, created_at").order("created_at", { ascending: false }).limit(6),
    supabase.from("ai_calls").select("created_at, request").eq("task", "vision_review").eq("status", "ok").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const refRows = (refs.data ?? []) as { title: string; kind: string; status: string; is_primary: boolean; body: string }[];
  const set = new Map(((settings.data ?? []) as { key: string; value: unknown }[]).map((s) => [s.key, typeof s.value === "string" ? s.value.trim() : ""]));
  const callRows = (calls.data ?? []) as { task: string; model: string; status: string; cost_usd: number | string; created_at: string }[];
  const mem = ((lastReview.data?.request ?? null) as { memory?: { profile: string | null; engine: { version: string; spec: boolean; rules: string[] } | null; knowledge: string[]; owner_instructions: boolean; vision_instructions: boolean; corrections: number }; frames?: number } | null) ?? null;
  const dot = (ok: boolean) => <span className={cn("inline-block h-2.5 w-2.5 shrink-0 rounded-full", ok ? "bg-brand" : "bg-red-500")} aria-hidden="true" />;

  return (
    <Card data-testid="ai-status">
      <h2 className="font-bold">{t("title")}</h2>

      {/* Conexión verificada ahora mismo desde el servidor */}
      <div className="mt-3 rounded-xl bg-mist px-3 py-2 text-sm">
        <p className="flex items-center gap-2 font-semibold">
          {dot(conn.ok)}
          {conn.ok ? t("connected") : conn.configured ? t("failed") : t("notConfigured")}
        </p>
        <p className="text-xs text-muted">
          {t("provider")} · {t("model", { model: conn.model ?? "—" })} · {t("checked", { at: df.format(new Date(conn.checkedAt)), code: conn.status ?? "—" })}
        </p>
        {conn.error ? <p className="text-xs text-red-700">{conn.error}</p> : null}
        <p className="text-xs text-muted">{month ? t("month", { cost: month.cost.toFixed(4), budget: MONTHLY_BUDGET_USD, calls: month.calls }) : t("monthUnknown")}</p>
      </div>

      {/* Lo que OpenAI tiene disponible en la base de datos */}
      <h3 className="mt-4 text-sm font-bold">{t("available")}</h3>
      <ul className="mt-1 space-y-1 text-sm">
        <li className="flex items-start gap-2">
          {dot(refRows.length >= 3)}
          <span>
            {t("refs", { n: refRows.length })}
            <ul className="text-xs text-muted">
              {refRows.map((r) => (
                <li key={r.title}>
                  {r.title} · {r.kind} · {r.status}
                  {r.is_primary ? ` · ${t("primary")}` : ""} · {t("chars", { n: r.body.length.toLocaleString(locale) })}
                </li>
              ))}
            </ul>
          </span>
        </li>
        <li className="flex items-center gap-2">
          {dot((profiles.count ?? 0) >= 25)}
          {t("profiles", { n: profiles.count ?? 0 })}
        </li>
        <li className="flex items-center gap-2">
          {dot(Boolean(cfg.data))}
          {cfg.data ? t("engine", { version: cfg.data.version, state: cfg.data.provisional ? t("provisional") : t("validated") }) : t("noEngine")}
        </li>
        <li className="flex items-center gap-2">
          {dot((knowledge.count ?? 0) > 0)}
          {t("articles", { n: knowledge.count ?? 0 })}
        </li>
        <li className="flex items-center gap-2">
          {dot(true)}
          {t("chatMemory", { n: chatMem.count ?? 0 })}
        </li>
        <li className="flex items-center gap-2">
          {dot(Boolean(set.get("instructions")))}
          {t("ownerInstructions", { state: set.get("instructions") ? t("yes") : t("no") })}
        </li>
        <li className="flex items-center gap-2">
          {dot(Boolean(set.get("vision_instructions")))}
          <span>
            {t("visionInstructions", { state: set.get("vision_instructions") ? t("yes") : t("no") })}{" "}
            <a href="#ai-vision-instructions" className="text-petrol underline">
              {t("goEdit")}
            </a>
          </span>
        </li>
      </ul>
      <p className="mt-1 text-xs text-muted">{t("howUsed")}</p>

      {/* Memoria usada en el último análisis real */}
      <h3 className="mt-4 text-sm font-bold">{t("lastUsed")}</h3>
      {mem?.memory && lastReview.data ? (
        <ul className="mt-1 text-xs text-muted">
          <li>{t("lastAt", { at: df.format(new Date(lastReview.data.created_at as string)), frames: mem.frames ?? "—" })}</li>
          <li>{t("lastProfile", { v: mem.memory.profile ?? "—" })}</li>
          <li>{t("lastEngine", { v: mem.memory.engine ? `${mem.memory.engine.version}${mem.memory.engine.spec ? "" : ` (${t("noRule")})`}` : "—" })}</li>
          <li>{t("lastKnowledge", { v: mem.memory.knowledge.join(" · ") || "—" })}</li>
          <li>{t("lastExtra", { owner: mem.memory.owner_instructions ? t("yes") : t("no"), vision: mem.memory.vision_instructions ? t("yes") : t("no"), n: mem.memory.corrections })}</li>
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted">{t("noAnalysisYet")}</p>
      )}

      {/* Últimas llamadas reales */}
      <h3 className="mt-4 text-sm font-bold">{t("recent")}</h3>
      {callRows.length ? (
        <ul className="mt-1 space-y-1 text-xs">
          {callRows.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <Badge tone={c.status === "ok" ? "success" : c.status === "budget" ? "warning" : "neutral"}>{c.status}</Badge>
              <span>
                {t(`task.${c.task.startsWith("analysis_") ? "analysis" : c.task}`)} · {c.model} · {Number(c.cost_usd).toFixed(4)} USD · {df.format(new Date(c.created_at))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted">{t("noCalls")}</p>
      )}
      <p className="mt-3 text-xs">
        <Link href="/admin/vision/validate" className="text-petrol underline">
          {t("debugLab")}
        </Link>{" "}
        ·{" "}
        <Link href="/admin/vision/references" className="text-petrol underline">
          {t("manageRefs")}
        </Link>
      </p>
    </Card>
  );
}

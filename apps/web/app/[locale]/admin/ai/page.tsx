import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteAiDocument, deleteAiKnowledge, runAiTask, setAiKnowledgeStatus } from "@/app/actions/ai";
import { AiCosts } from "@/components/admin/ai-costs";
import { OpenAiStatus } from "@/components/admin/openai-status";
import { manageCorrection, restoreInstructions } from "@/app/actions/ai";
import { internalRules } from "@/lib/vision-visual";
import { DEFAULT_SCORE_BANDS, parseScoreBands, scanBias } from "@playnex/core";
import { AdvancedForm, CapacityTest, KnowledgeForm, PdfUpload, SettingsForm } from "@/components/ai-admin-forms";
import { Badge, buttonClass, Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { aiGateway, gatewayFetch } from "@/lib/ai-gateway";
import { requireAdmin } from "@/lib/admin";

type Knowledge = {
  id: string;
  title: string;
  body: string;
  topic: string;
  source: "own" | "playnex" | "external";
  status: "approved" | "pending" | "rejected";
  origin_url: string | null;
  embedded_at: string | null;
  updated_at: string;
};
type Health = Record<string, { ok?: boolean; [k: string]: unknown }>;

const VIEWS = ["pending", "own", "playnex", "rejected"] as const;

/**
 * Panel de la IA: estado REAL de OpenAI (la única IA de GNOHUB), documentos y memoria que usa,
 * conocimientos del chat e instrucciones permanentes. El antiguo servidor propio (Qwen) solo aparece
 * si algún día se vuelve a configurar.
 */
export default async function AdminAiPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ view?: string; edit?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase } = await requireAdmin(locale, "/admin/ai");
  const t = await getTranslations("AdminAi");
  const sp = await searchParams;
  const view = (VIEWS as readonly string[]).includes(sp.view ?? "") ? (sp.view as (typeof VIEWS)[number]) : "pending";
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  let q = supabase.from("ai_knowledge").select("id, title, body, topic, source, status, origin_url, embedded_at, updated_at").order("updated_at", { ascending: false }).limit(100);
  q = view === "pending" ? q.eq("status", "pending") : view === "rejected" ? q.eq("status", "rejected") : q.eq("source", view).eq("status", "approved");
  const [{ data: items }, { data: counts }, { data: docs }, { data: settings }] = await Promise.all([
    q,
    supabase.from("ai_knowledge").select("source, status"),
    supabase.from("ai_documents").select("id, title, status, error, pages, created_at").order("created_at", { ascending: false }).limit(30),
    supabase.from("ai_settings").select("key, value"),
  ]);
  const { data: history } = await supabase.from("ai_settings_history").select("id, key, value, meta, saved_at").order("saved_at", { ascending: false }).limit(20);
  // Detector de sesgos por procedencia: reglas internas y cada texto de instrucciones guardado
  const sources: { source: string; text: string }[] = [
    ...internalRules(),
    ...(["vision_instructions", "vision_instructions_v2", "instructions"] as const).filter((k) => typeof set.get(k) === "string").map((k) => ({ source: k, text: set.get(k) as string })),
  ];
  const biasHits = sources.flatMap((x) => scanBias(x.text).map((h) => ({ ...h, where: x.source })));
  const { data: corrections } = await supabase
    .from("vision_diagnosis_reviews")
    .select("id, item_label, verdict, modified_text, comment, active, created_at, vision_analyses(vision_videos(stroke))")
    .order("created_at", { ascending: false })
    .limit(50);
  const list = (items ?? []) as Knowledge[];
  const all = (counts ?? []) as { source: string; status: string }[];
  const count = {
    pending: all.filter((x) => x.status === "pending").length,
    own: all.filter((x) => x.source === "own" && x.status === "approved").length,
    playnex: all.filter((x) => x.source === "playnex" && x.status === "approved").length,
    rejected: all.filter((x) => x.status === "rejected").length,
  };
  const set = new Map(((settings ?? []) as { key: string; value: unknown }[]).map((s) => [s.key, s.value]));
  const editing = sp.edit ? list.find((k) => k.id === sp.edit) : undefined;

  // Estado del servidor de IA
  const configured = Boolean(aiGateway());
  let health: Health | null = null;
  if (configured) {
    const res = await gatewayFetch("/health?detail=1", {}, 15000);
    health = res?.ok ? ((await res.json()) as Health) : null;
  }

  return (
    <div className="space-y-6">
      <OpenAiStatus supabase={supabase} locale={locale} />
      <AiCosts supabase={supabase} alerts={Array.isArray(set.get("ai_budget_alerts")) ? (set.get("ai_budget_alerts") as number[]) : [50, 80, 100]} />
      <Card>
        <h2 className="font-bold">{t("advanced.title")}</h2>
        <p className="text-sm text-muted">{t("advanced.hint")}</p>
        <div className="mt-3">
          <AdvancedForm
            evalCfg={{ players: (set.get("vision_eval") as { players?: string } | undefined)?.players ?? "v1", staff: (set.get("vision_eval") as { staff?: string } | undefined)?.staff ?? "v2" }}
            bands={set.has("vision_score_bands") ? parseScoreBands(set.get("vision_score_bands")) : DEFAULT_SCORE_BANDS}
            alerts={Array.isArray(set.get("ai_budget_alerts")) ? (set.get("ai_budget_alerts") as number[]) : [50, 80, 100]}
            limits={{ chat_daily: Number((set.get("ai_limits") as { chat_daily?: number } | undefined)?.chat_daily ?? 40), analysis_chat_daily: Number((set.get("ai_limits") as { analysis_chat_daily?: number } | undefined)?.analysis_chat_daily ?? 30) }}
          />
        </div>
      </Card>
      <Card data-testid="ai-neutrality">
        <h2 className="font-bold">{t("neutrality.title")}</h2>
        <ul className="mt-2 space-y-1 text-sm" data-testid="neutrality-sources">
          {sources.map((x) => {
            const n = biasHits.filter((h) => h.where === x.source).length;
            return (
              <li key={x.source} className={n ? "text-red-800" : ""}>
                {n ? "⚠" : "✓"} {t(`neutrality.source.${x.source}` as "neutrality.source.rules_v1")}: {n ? t("neutrality.found", { n }) : t("neutrality.none")}
              </li>
            );
          })}
        </ul>
        {biasHits.length ? (
          <ul className="mt-2 space-y-1 text-sm text-red-800" data-testid="neutrality-hits">
            {biasHits.map((h, i) => (
              <li key={i}>
                ⚠ <b>{t(`neutrality.code.${h.code}` as "neutrality.code.doubt_lower")}</b> ({t(`neutrality.source.${h.where}` as "neutrality.source.rules_v1")}): «{h.sentence}»
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-2 text-xs text-muted">{t("neutrality.disclaimer")}</p>
        <p className="mt-1 text-xs text-muted">{t("neutrality.hint")}</p>
        <h3 className="mt-4 text-sm font-bold">{t("history.title")}</h3>
        {(history ?? []).length ? (
          <ul className="mt-1 divide-y divide-ink/10 text-sm" data-testid="instructions-history">
            {((history ?? []) as { id: number; key: string; value: unknown; meta: { version?: number } | null; saved_at: string }[]).map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  {h.key === "vision_instructions" ? t("history.vision") : h.key === "vision_instructions_v2" ? t("history.visionV2") : t("history.general")} · v{h.meta?.version ?? "—"} · {typeof h.value === "string" ? Array.from(h.value).length.toLocaleString(locale) : 0} {t("history.chars")} · {df.format(new Date(h.saved_at))}
                </span>
                <form action={restoreInstructions}>
                  <input type="hidden" name="id" value={h.id} />
                  <button className="text-xs font-semibold text-petrol hover:underline">{t("history.restore")}</button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted">{t("history.empty")}</p>
        )}
      </Card>
      <Card data-testid="ai-corrections">
        <h2 className="font-bold">{t("corrections.title")}</h2>
        <p className="text-sm text-muted">{t("corrections.hint")}</p>
        {(corrections ?? []).length ? (
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {((corrections ?? []) as unknown as { id: string; item_label: string; verdict: string; modified_text: string | null; comment: string | null; active: boolean; created_at: string; vision_analyses: { vision_videos: { stroke: string | null } | null } | null }[]).map((c) => (
              <li key={c.id} className={`space-y-1 py-2 ${c.active ? "" : "opacity-60"}`}>
                <p>
                  <b>{c.item_label}</b> · {t(`corrections.verdict.${c.verdict}` as "corrections.verdict.modify")} · {(c.vision_analyses?.vision_videos?.stroke ?? "").replace(/_/g, " ")} · {df.format(new Date(c.created_at))}
                </p>
                {c.modified_text ? <p className="text-muted">→ {c.modified_text}</p> : null}
                {c.comment ? <p className="text-xs text-muted">{c.comment}</p> : null}
                <div className="flex flex-wrap gap-2">
                  <form action={manageCorrection}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="op" value="toggle" />
                    <input type="hidden" name="active" value={c.active ? "false" : "true"} />
                    <button className="text-xs font-semibold text-petrol hover:underline">{c.active ? t("corrections.deactivate") : t("corrections.activate")}</button>
                  </form>
                  <form action={manageCorrection} className="flex gap-1">
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="op" value="edit" />
                    <input name="text" defaultValue={c.modified_text ?? ""} aria-label={t("corrections.edit")} className="w-48 rounded border border-ink/15 px-2 text-xs" />
                    <button className="text-xs font-semibold text-petrol hover:underline">{t("corrections.edit")}</button>
                  </form>
                  <form action={manageCorrection}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="op" value="delete" />
                    <button className="text-xs font-semibold text-red-700 hover:underline">{t("delete")}</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">{t("corrections.empty")}</p>
        )}
      </Card>
      {configured ? (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold">{t("status")}</h2>
            <p className="text-sm text-muted">{!configured ? t("offline") : health ? t("online") : t("unreachable")}</p>
          </div>
          {configured ? (
            <div className="flex flex-wrap gap-2">
              <form action={runAiTask}>
                <input type="hidden" name="task" value="sync" />
                <button className={buttonClass.secondary}>{t("syncNow")}</button>
              </form>
              <form action={runAiTask}>
                <input type="hidden" name="task" value="research" />
                <button className={buttonClass.primary}>{t("researchNow")}</button>
              </form>
            </div>
          ) : null}
        </div>
        {health ? (
          <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            {(["ollama", "searxng", "crawl4ai", "knowledge", "memory"] as const).map((k) => (
              <li key={k} className="flex items-center gap-2 rounded-xl bg-mist px-3 py-2">
                <span className={cn("h-2.5 w-2.5 rounded-full", health![k]?.ok ? "bg-brand" : "bg-red-500")} aria-hidden="true" />
                <span className="font-semibold">{t(`svc.${k}`)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <h2 className="font-bold">{t("knowledge")}</h2>
          <p className="text-sm text-muted">{t("knowledgeHint")}</p>
          <p className="mt-1 text-xs text-muted">{t("knowledgeScope")}</p>
          <nav className="mt-3 flex flex-wrap gap-2" aria-label={t("knowledge")}>
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={{ pathname: "/admin/ai", query: { view: v } }}
                className={cn("rounded-full px-3 py-1 text-sm font-semibold", v === view ? "bg-petrol text-brand-ink" : "bg-mist hover:bg-mist/70")}
              >
                {t(`views.${v}`)} ({count[v]})
              </Link>
            ))}
          </nav>
          {list.length ? (
            <ul className="mt-4 divide-y divide-ink/10" data-testid="ai-knowledge-list">
              {list.map((k) => (
                <li key={k.id} className="py-3">
                  <details>
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block font-semibold">{k.title}</span>
                        <span className="text-xs text-muted">
                          {t(`topics.${k.topic}`)} · {df.format(new Date(k.updated_at))}
                          {k.status === "approved" && !k.embedded_at ? ` · ${t("notIndexed")}` : ""}
                        </span>
                      </span>
                      <Badge tone={k.status === "approved" ? "success" : k.status === "pending" ? "warning" : "neutral"}>{t(`state.${k.status}`)}</Badge>
                    </summary>
                    <p className="mt-2 max-h-60 overflow-y-auto whitespace-pre-line rounded-xl bg-mist p-3 text-sm">{k.body}</p>
                    {k.origin_url ? (
                      <a href={k.origin_url} target="_blank" rel="noopener noreferrer" className="mt-1 block truncate text-xs text-petrol underline">
                        {k.origin_url}
                      </a>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {k.status !== "approved" ? (
                        <form action={setAiKnowledgeStatus}>
                          <input type="hidden" name="id" value={k.id} />
                          <input type="hidden" name="status" value="approved" />
                          <button className={buttonClass.primary}>{t("approve")}</button>
                        </form>
                      ) : null}
                      {k.status === "pending" ? (
                        <form action={setAiKnowledgeStatus}>
                          <input type="hidden" name="id" value={k.id} />
                          <input type="hidden" name="status" value="rejected" />
                          <button className={buttonClass.secondary}>{t("reject")}</button>
                        </form>
                      ) : null}
                      {k.source !== "playnex" ? (
                        <>
                          <Link href={{ pathname: "/admin/ai", query: { view, edit: k.id } }} className={buttonClass.secondary}>
                            {t("edit")}
                          </Link>
                          <form action={deleteAiKnowledge}>
                            <input type="hidden" name="id" value={k.id} />
                            <button className={`${buttonClass.secondary} text-red-700`}>{t("delete")}</button>
                          </form>
                        </>
                      ) : (
                        <p className="text-xs text-muted">{t("playnexManaged")}</p>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-muted">{t("empty")}</p>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="font-bold">{editing ? t("editTitle") : t("addTitle")}</h2>
            <div className="mt-3">
              <KnowledgeForm key={editing?.id ?? "new"} item={editing ? { id: editing.id, title: editing.title, body: editing.body, topic: editing.topic } : undefined} />
            </div>
          </Card>
          {configured || (docs ?? []).length ? (
          <Card>
            <h2 className="font-bold">{t("pdfs")}</h2>
            <p className="text-sm text-muted">{t("pdfsHint")}</p>
            <div className="mt-3">
              <PdfUpload />
            </div>
            {(docs ?? []).length ? (
              <ul className="mt-3 divide-y divide-ink/10 text-sm">
                {((docs ?? []) as { id: string; title: string; status: string; error: string | null; pages: number | null }[]).map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{d.title}</span>
                      <span className="text-xs text-muted">
                        {t(`docState.${d.status}`)}
                        {d.pages ? ` · ${d.pages} ${t("pages")}` : ""}
                        {d.error ? ` · ${d.error}` : ""}
                      </span>
                    </span>
                    <form action={deleteAiDocument}>
                      <input type="hidden" name="id" value={d.id} />
                      <button className="text-xs font-semibold text-red-700 hover:underline">{t("delete")}</button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
          ) : (
            <Card>
              <h2 className="font-bold">{t("pdfs")}</h2>
              <p className="text-sm text-muted">{t("pdfsOpenAi")}</p>
              <Link href="/admin/vision/references" className={`${buttonClass.secondary} mt-3`}>
                {t("goReferences")}
              </Link>
            </Card>
          )}
          <Card>
            <h2 className="font-bold">{t("settings")}</h2>
            <div className="mt-3">
              <SettingsForm
                instructions={typeof set.get("instructions") === "string" ? (set.get("instructions") as string) : ""}
                visionInstructions={typeof set.get("vision_instructions") === "string" ? (set.get("vision_instructions") as string) : ""}
                visionInstructionsV2={typeof set.get("vision_instructions_v2") === "string" ? (set.get("vision_instructions_v2") as string) : null}
                topics={Array.isArray(set.get("research_topics")) ? (set.get("research_topics") as string[]) : []}
                every={Number(set.get("research_every_hours") ?? 168)}
                research={configured}
              />
            </div>
            <div className="mt-4 border-t border-ink/10 pt-3">
              <CapacityTest />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

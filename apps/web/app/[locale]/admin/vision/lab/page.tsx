import { labCalibration, pointsTo10, POINTS_KEYS, POINTS_MAX, toStoredReview, type LabRow, type OpenAiEval, type PointsKey } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteLabReference, saveLabReference, saveLabRunReview } from "@/app/actions/lab";
import { LabCompare } from "@/components/admin/lab-compare";
import { LabRunner } from "@/components/admin/lab-runner";
import { buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { aiConfig } from "@/lib/ai-openai";
import { requireAdmin } from "@/lib/admin";
import { compareLetter, labBudget, listModels } from "@/lib/lab";
import { SHORT_NAMES } from "@/lib/vision-result";

/**
 * LABORATORIO DE CALIBRACIÓN (solo administración, con tu sesión: permisos de Supabase).
 * Elige un análisis, configura la prueba (modelo, fotogramas, resolución, agrupación, versión,
 * PROMPT MAESTRO, repeticiones y presupuesto), mira el coste estimado y confirma. Compara la V1
 * original, las pruebas y la valoración de entrenadores. No toca las evaluaciones de los jugadores.
 */
type Stored = { total: { byKey: Record<string, number | null>; score100: number | null; maxEvaluated: number }; overall_confidence: number; perspective_seen?: string; hand?: string | null; stroke_check?: { verdict: string }; v2?: { errors: { kind: string; deducted: number | null }[] }; qc?: { code: string }[]; gno?: { errors: unknown[] }; variant?: string };
type Review = { invented: number | null; unjustified: number | null; corrections: number | null; evidence: number | null; note: string | null };
type Run = { id: string; kind: string; status: string; config: Record<string, unknown>; cost_usd: number | string; estimate_usd: number | string; usage: Record<string, number | string | null> | null; latency_ms: number | null; result: { stored: Stored } | null; answer: string | null; error: string | null; review: Review | null; created_at: string };

export default async function LabPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ analysis?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { analysis: aid } = await searchParams;
  const { supabase } = await requireAdmin(locale, "/admin/vision/lab");
  const t = await getTranslations("AdminLab");
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });
  const budget = await labBudget(supabase);

  const { data: list } = await supabase
    .from("vision_analyses")
    .select("id, created_at, keyframes_path, vision_videos(stroke, laterality, perspective_deg, storage_path)")
    .not("keyframes_path", "is", null)
    .order("created_at", { ascending: false })
    .limit(30);
  const analyses = (list ?? []) as unknown as { id: string; created_at: string; vision_videos: { stroke: string | null; laterality: string | null; perspective_deg: number | null; storage_path: string | null } | null }[];
  const id = aid && /^[0-9a-f-]{36}$/i.test(aid) ? aid : null;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-8">
      <div>
        <h1 className="text-2xl font-black text-petrol">{t("title")}</h1>
        <p className="text-sm text-muted">{t("subtitle")}</p>
        <p className="mt-2 rounded-xl bg-mist p-2 text-sm" data-testid="lab-budget">
          {t("budget", { spent: budget.spent.toFixed(4), reserved: budget.reserved.toFixed(4), remaining: budget.remaining.toFixed(4), limit: budget.limit })}
        </p>
      </div>
      {!aiConfig() ? <p className="text-sm text-red-700">{t("offline")}</p> : null}

      <Card>
        <h2 className="font-bold">{t("pick")}</h2>
        <p className="text-xs text-muted">
          {t("pickHint")}{" "}
          <Link href="/vision/new" className="font-semibold text-petrol underline">
            {t("newVideo")}
          </Link>
        </p>
        <ul className="mt-2 max-h-64 divide-y divide-ink/10 overflow-y-auto text-sm">
          {analyses.map((a) => (
            <li key={a.id}>
              <Link href={`/admin/vision/lab?analysis=${a.id}`} className={`flex justify-between gap-2 px-2 py-1.5 hover:bg-mist ${a.id === id ? "bg-mist font-bold" : ""}`}>
                <span>
                  {(a.vision_videos?.stroke ?? "—").replace(/_/g, " ")} · {a.vision_videos?.laterality === "left" ? t("left") : a.vision_videos?.laterality === "right" ? t("right") : "—"} · {a.vision_videos?.perspective_deg ?? "—"}°
                </span>
                <span className="text-muted">
                  {df.format(new Date(a.created_at))} {a.vision_videos?.storage_path ? `· ${t("hasVideo")}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      {id ? <Analysis supabase={supabase} id={id} locale={locale} /> : null}
    </main>
  );
}

async function Analysis({ supabase, id, locale }: { supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"]; id: string; locale: string }) {
  const t = await getTranslations("AdminLab");
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });
  const { data: an } = await supabase.from("vision_analyses").select("id, contact_t, keyframes_path, vision_videos(stroke, laterality, perspective_deg, storage_path, width, height, duration_seconds)").eq("id", id).maybeSingle();
  if (!an) return <p className="text-sm">{t("notFound")}</p>;
  const vid = an.vision_videos as unknown as { stroke: string | null; laterality: string | null; perspective_deg: number | null; storage_path: string | null; width: number | null; height: number | null; duration_seconds: number | null };
  // Vídeo original (la política de almacenamiento solo lo deja ver al dueño o al equipo)
  const videoUrl = vid.storage_path ? ((await supabase.storage.from("vision-videos").createSignedUrl(vid.storage_path, 3600)).data?.signedUrl ?? null) : null;
  const [models, { data: hist }, { data: origCall }, { data: runsData }, { data: refsData }, { data: diag }, { data: fsData }] = await Promise.all([
    listModels(),
    supabase.from("ai_settings_history").select("id, key, saved_at, meta").in("key", ["vision_instructions", "vision_instructions_v2"]).order("saved_at", { ascending: false }).limit(10),
    supabase.from("ai_calls").select("model, response, input_tokens, cached_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms, request").eq("analysis_id", id).eq("task", "vision_review").eq("status", "ok").order("created_at").limit(1).maybeSingle(),
    supabase.from("vision_lab_runs").select("id, kind, status, config, cost_usd, estimate_usd, usage, latency_ms, result, answer, error, review, created_at").eq("analysis_id", id).order("created_at"),
    supabase.from("vision_lab_references").select("id, coach_name, scores, explanation, created_at").eq("analysis_id", id).order("created_at"),
    supabase.from("vision_diagnosis_reviews").select("verdict").eq("analysis_id", id),
    supabase.from("vision_lab_framesets").select("id, settings, sha256, created_at").eq("analysis_id", id).order("created_at", { ascending: false }),
  ]);
  const framesets = ((fsData ?? []) as { id: string; settings: { frames: number; resolution: number; grouping: string }; sha256: string; created_at: string }[]).map((f) => ({
    id: f.id,
    label: `${f.settings.frames} × ${f.settings.resolution}px ${t(`g.${f.settings.grouping}` as "g.sheets")} · ${f.sha256.slice(0, 8)} · ${df.format(new Date(f.created_at))}`,
  }));
  const runs = (runsData ?? []) as Run[];
  const refs = (refsData ?? []) as { id: string; coach_name: string; scores: Partial<Record<PointsKey, number>>; explanation: string | null; created_at: string }[];
  const prompts = [
    { value: "v2", label: t("promptV2") },
    { value: "current", label: t("promptV1") },
    ...((hist ?? []) as { id: number; key: string; saved_at: string; meta: { version?: number } | null }[]).map((h) => ({ value: String(h.id), label: `${t("promptHistory")} · ${h.key === "vision_instructions_v2" ? "V2" : "V1"} v${h.meta?.version ?? "?"} · ${df.format(new Date(h.saved_at))}` })),
  ];

  // Filas de la comparativa: la evaluación V1 original y cada prueba completada
  type Line = { key: string; label: string; letter: string | null; config: string; stored: Stored | null; model: string; tokens: string; cache: string; ms: number | null; cost: number | null; status: string; review: Review | null; frames: string };
  const lines: Line[] = [];
  const origReq = (origCall?.request ?? {}) as { version?: string };
  if (origCall?.response) {
    let stored: Stored | null = null;
    try {
      stored = toStoredReview(origCall.response as OpenAiEval) as unknown as Stored;
    } catch {
      stored = null;
    }
    lines.push({ key: "orig", label: t("original", { v: origReq.version ?? "v1" }), letter: null, config: "original", stored, model: origCall.model, tokens: `${origCall.input_tokens}/${origCall.output_tokens}/${origCall.reasoning_tokens}`, cache: `${origCall.cached_tokens}/—`, ms: origCall.latency_ms, cost: Number(origCall.cost_usd), status: "completed", review: null, frames: "—" });
  }
  for (const r of runs.filter((x) => x.kind === "eval")) {
    const c = r.config as { version?: string; source?: string; frames_sent?: number; resolution?: number; grouping?: string; model?: string; prompt?: string; repetition?: number; images?: number; variant?: string; effort?: string; images_sha256?: string | null };
    const letter = compareLetter(c);
    const cfgKey = `${c.version}|${c.variant ?? "full"}|${c.effort ?? "high"}|${c.source === "stored" ? "stored" : `${c.frames_sent}|${c.resolution}|${c.grouping}`}|${c.model}|${c.prompt}`;
    lines.push({
      key: r.id,
      label: `${letter ? `${letter} · ` : ""}${String(c.version).toUpperCase()}${c.variant === "essential" ? " Essential" : ""} · ${t(c.effort === "medium" ? "effortMedium" : "effortHigh")} · ${c.source === "stored" ? t("sourceStored") : `${c.frames_sent} × ${c.resolution}px ${t(`g.${c.grouping}` as "g.sheets")}`} · ${t("promptShort", { v: String(c.prompt) })}${c.repetition && c.repetition > 1 ? ` · #${c.repetition}` : ""}`,
      letter,
      config: cfgKey,
      stored: r.result?.stored ?? null,
      model: String(c.model ?? "—"),
      tokens: r.usage ? `${r.usage.input ?? "—"}/${r.usage.output ?? "—"}/${r.usage.reasoning ?? "—"}` : "—",
      cache: r.usage ? `${r.usage.cached ?? 0}/${r.usage.cache_write ?? "—"}` : "—",
      ms: r.latency_ms,
      cost: Number(r.cost_usd),
      status: r.status,
      review: r.review,
      frames: c.images_sha256 ? c.images_sha256.slice(0, 8) : t("framesUnsaved"),
    });
  }
  const rows: LabRow[] = lines.filter((l) => l.stored).map((l) => ({ id: l.key, label: l.label, config: l.config, scores: Object.fromEntries(POINTS_KEYS.map((k) => [k, pointsTo10(k, l.stored!.total.byKey[k])])), total100: l.stored!.total.score100 }));
  const cal = labCalibration(rows, refs);
  const errs = (s: Stored | null) => {
    if (!s) return { confirmed: "—", hyp: "—" };
    if (s.v2) {
      const n = (k: string) => s.v2!.errors.filter((e) => e.kind === k).length;
      return { confirmed: `${n("confirmed")}/${n("possible")}/${n("improvable")}`, hyp: String(n("hypothesis")) };
    }
    return { confirmed: `${s.gno?.errors.length ?? 0}*`, hyp: "—" };
  };
  // Nota de referencia de entrenadores sobre 100 (media de las valoraciones completas)
  const coachTotals = refs.filter((r) => POINTS_KEYS.every((k) => typeof r.scores[k] === "number")).map((r) => POINTS_KEYS.reduce((a, k) => a + (r.scores[k]! / 10) * POINTS_MAX[k], 0));
  const coach100 = coachTotals.length ? coachTotals.reduce((a, b) => a + b, 0) / coachTotals.length : null;
  // Variación entre repeticiones de la misma configuración (objetivo: ≤ 3 puntos sobre 100)
  const spread = Object.entries(
    lines.filter((l) => l.letter && l.stored?.total.score100 !== null && l.stored).reduce<Record<string, number[]>>((a, l) => ((a[`${l.letter}|${l.frames}`] ??= []).push(l.stored!.total.score100!), a), {}),
  )
    .filter(([, v]) => v.length > 1)
    .map(([k, v]) => ({ letter: k.split("|")[0]!, frames: k.split("|")[1]!, n: v.length, range: Math.max(...v) - Math.min(...v) }));
  const f1 = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toFixed(1).replace(".", ","));

  return (
    <>
      <Card>
        <h2 className="font-bold">{(vid.stroke ?? "").replace(/_/g, " ")}</h2>
        <p className="text-sm text-muted">
          {t("videoInfo", { w: vid.width ?? "—", h: vid.height ?? "—", d: vid.duration_seconds ?? "—", impact: an.contact_t ?? "—", video: videoUrl ? t("yes") : t("no"), sheets: an.keyframes_path ? t("yes") : t("no") })}
        </p>
        <p className="mt-1 text-xs text-muted">{t("noUpscale")}</p>
        <div className="mt-4">
          <LabRunner analysisId={id} videoUrl={videoUrl} contactT={an.contact_t === null ? null : Number(an.contact_t)} models={models} prompts={prompts} defaults={{ model: aiConfig()?.model ?? "gpt-6.3-astra" }} framesets={framesets} />
        </div>
      </Card>

      <Card data-testid="lab-compare-card">
        <h2 className="font-bold">{t("cmp.title")}</h2>
        <div className="mt-2">
          <LabCompare analysisId={id} videoUrl={videoUrl} contactT={an.contact_t === null ? null : Number(an.contact_t)} models={models} framesets={framesets} hasReference={lines.some((l) => l.letter === "A" && l.status === "completed")} />
        </div>
      </Card>

      <Card data-testid="lab-table">
        <h2 className="font-bold">{t("compare")}</h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-ink/10">
                <th className="p-1">{t("col.test")}</th>
                <th className="p-1">{t("col.stroke")}</th>
                <th className="p-1">{t("col.hand")}</th>
                <th className="p-1">{t("col.persp")}</th>
                {POINTS_KEYS.map((k) => (
                  <th key={k} className="p-1">
                    {SHORT_NAMES[k]}
                  </th>
                ))}
                <th className="p-1">{t("col.total")}</th>
                <th className="p-1">{t("col.coachDiff")}</th>
                <th className="p-1">{t("col.confirmed")}</th>
                <th className="p-1">{t("col.hyp")}</th>
                <th className="p-1">{t("col.qc")}</th>
                <th className="p-1">{t("col.conf")}</th>
                <th className="p-1">{t("col.time")}</th>
                <th className="p-1">{t("col.tokens")}</th>
                <th className="p-1">{t("col.cache")}</th>
                <th className="p-1">{t("col.cost")}</th>
                <th className="p-1">{t("col.frames")}</th>
                <th className="p-1">{t("col.review")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const e = errs(l.stored);
                return (
                  <tr key={l.key} className="border-b border-ink/5 align-top">
                    <td className="p-1 font-semibold">
                      {l.label}
                      <br />
                      <span className="font-normal text-muted">{l.model}</span>
                      {l.status !== "completed" ? <span className="block text-amber-700">{t(`status.${l.status}` as "status.running")}</span> : null}
                    </td>
                    <td className="p-1">{l.stored?.stroke_check?.verdict ?? "—"}</td>
                    <td className="p-1">{l.stored?.hand ?? "—"}</td>
                    <td className="p-1">{l.stored?.perspective_seen ?? "—"}</td>
                    {POINTS_KEYS.map((k) => (
                      <td key={k} className="p-1 tabular-nums">
                        {f1(pointsTo10(k, l.stored?.total.byKey[k]))}
                      </td>
                    ))}
                    <td className="p-1 font-bold tabular-nums">{l.stored?.total.score100 === null || !l.stored ? "—" : f1(l.stored.total.score100 / 10)}</td>
                    <td className="p-1 tabular-nums">{coach100 !== null && l.stored?.total.score100 !== null && l.stored ? `${l.stored.total.score100 - coach100 > 0 ? "+" : ""}${f1(l.stored.total.score100 - coach100)}` : "—"}</td>
                    <td className="p-1">{e.confirmed}</td>
                    <td className="p-1">{e.hyp}</td>
                    <td className="p-1">{l.stored?.qc ? l.stored.qc.length : "—"}</td>
                    <td className="p-1">{l.stored ? `${Math.round(l.stored.overall_confidence * 100)} %` : "—"}</td>
                    <td className="p-1">{l.ms ? `${(l.ms / 1000).toFixed(0)} s` : "—"}</td>
                    <td className="p-1">{l.tokens}</td>
                    <td className="p-1">{l.cache}</td>
                    <td className="p-1">{l.cost !== null ? l.cost.toFixed(4) : "—"}</td>
                    <td className="p-1 font-mono">{l.frames}</td>
                    <td className="p-1">
                      {l.key !== "orig" && l.status === "completed" ? (
                        <details>
                          <summary className="cursor-pointer">{l.review ? t("rev.done", { inv: l.review.invented ?? "—", unj: l.review.unjustified ?? "—", cor: l.review.corrections ?? "—", ev: l.review.evidence ?? "—" }) : t("rev.add")}</summary>
                          <form action={saveLabRunReview} className="mt-1 grid w-56 grid-cols-2 gap-1">
                            <input type="hidden" name="id" value={l.key} />
                            <label>
                              {t("rev.invented")}
                              <input name="invented" inputMode="numeric" defaultValue={l.review?.invented ?? ""} className="w-full rounded border border-ink/15 px-1" />
                            </label>
                            <label>
                              {t("rev.unjustified")}
                              <input name="unjustified" inputMode="numeric" defaultValue={l.review?.unjustified ?? ""} className="w-full rounded border border-ink/15 px-1" />
                            </label>
                            <label>
                              {t("rev.corrections")}
                              <input name="corrections" inputMode="numeric" defaultValue={l.review?.corrections ?? ""} className="w-full rounded border border-ink/15 px-1" />
                            </label>
                            <label>
                              {t("rev.evidence")}
                              <input name="evidence" inputMode="numeric" defaultValue={l.review?.evidence ?? ""} className="w-full rounded border border-ink/15 px-1" />
                            </label>
                            <textarea name="note" rows={2} defaultValue={l.review?.note ?? ""} placeholder={t("rev.note")} aria-label={t("rev.note")} className="col-span-2 rounded border border-ink/15 px-1" />
                            <button className={`${buttonClass.secondary} col-span-2`}>{t("rev.save")}</button>
                          </form>
                        </details>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-[11px] text-muted">{t("tableNote")}</p>
        <p className="mt-1 text-[11px] text-muted">{t("tableNote2")}</p>
        {spread.length ? (
          <ul className="mt-2 text-xs" data-testid="lab-spread">
            {spread.map((x) => (
              <li key={`${x.letter}${x.frames}`} className={x.range <= 3 ? "text-emerald-800" : "text-amber-800"}>
                {t("spread", { letter: x.letter, n: x.n, range: f1(x.range), frames: x.frames })}
              </li>
            ))}
          </ul>
        ) : null}
        {(diag ?? []).length ? <p className="mt-1 text-[11px]">{t("coachReviews", { n: (diag ?? []).length })}</p> : null}
      </Card>

      <Card data-testid="lab-calibration">
        <h2 className="font-bold">{t("calTitle")}</h2>
        <p className="text-xs text-muted">{t("calHint")}</p>
        {cal ? (
          <div className="mt-2 space-y-2 text-sm">
            <p>{t("calSummary", { mae: f1(cal.mae), bias: cal.bias === null ? "—" : `${cal.bias > 0 ? "+" : ""}${f1(cal.bias)}`, trend: cal.bias === null ? "—" : cal.bias > 0.25 ? t("over") : cal.bias < -0.25 ? t("under") : t("neutral") })}</p>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-ink/10">
                  <th className="p-1" />
                  {POINTS_KEYS.map((k) => (
                    <th key={k} className="p-1">
                      {SHORT_NAMES[k]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="p-1 font-semibold">{t("calRef")}</td>
                  {POINTS_KEYS.map((k) => (
                    <td key={k} className="p-1">
                      {f1(cal.ref[k])}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-1 font-semibold">{t("calMae")}</td>
                  {POINTS_KEYS.map((k) => (
                    <td key={k} className="p-1">
                      {f1(cal.bySection[k]?.mae)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-1 font-semibold">{t("calBias")}</td>
                  {POINTS_KEYS.map((k) => (
                    <td key={k} className="p-1">
                      {cal.bySection[k] ? `${cal.bySection[k]!.bias > 0 ? "+" : ""}${f1(cal.bySection[k]!.bias)}` : "—"}
                    </td>
                  ))}
                </tr>
                {cal.per.map((p) => (
                  <tr key={p.id} className="border-t border-ink/5">
                    <td className="p-1 text-muted">{rows.find((r) => r.id === p.id)?.label}</td>
                    {POINTS_KEYS.map((k) => (
                      <td key={k} className="p-1">
                        {p.diffs[k] === null ? "—" : `${p.diffs[k]! > 0 ? "+" : ""}${f1(p.diffs[k])}`}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {cal.consistency.length ? (
              <ul className="text-xs">
                {cal.consistency.map((c) => (
                  <li key={c.config}>{t("consistency", { n: c.n, sd: f1(c.sd) })}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">{t("noConsistency")}</p>
            )}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">{t("noRefs")}</p>
        )}
        <ul className="mt-3 space-y-1 text-xs">
          {refs.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              <b>{r.coach_name}</b> · {POINTS_KEYS.map((k) => `${SHORT_NAMES[k]} ${f1(r.scores[k])}`).join(" · ")} {r.explanation ? `· ${r.explanation}` : ""}
              <form action={deleteLabReference}>
                <input type="hidden" name="id" value={r.id} />
                <button className="text-red-700 hover:underline">{t("delete")}</button>
              </form>
            </li>
          ))}
        </ul>
        <form action={saveLabReference} className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
          <input type="hidden" name="analysis_id" value={id} />
          <input name="coach" required placeholder={t("coachName")} aria-label={t("coachName")} className="rounded-lg border border-ink/15 px-2 py-1 sm:col-span-4" />
          {POINTS_KEYS.map((k) => (
            <label key={k} className="text-xs">
              {SHORT_NAMES[k]} (/10)
              <input name={k} inputMode="decimal" className="mt-0.5 w-full rounded-lg border border-ink/15 px-2 py-1" />
            </label>
          ))}
          <textarea name="explanation" rows={2} placeholder={t("explanation")} aria-label={t("explanation")} className="rounded-lg border border-ink/15 px-2 py-1 sm:col-span-4" />
          <button className={`${buttonClass.secondary} sm:col-span-4`}>{t("saveRef")}</button>
        </form>
      </Card>

      {runs.some((r) => r.kind !== "eval") ? (
        <Card>
          <h2 className="font-bold">{t("chatResults")}</h2>
          <ul className="mt-2 space-y-2 text-xs">
            {runs
              .filter((r) => r.kind !== "eval")
              .map((r) => (
                <li key={r.id} className="rounded-xl bg-mist/60 p-2">
                  <b>{String((r.config as { question?: string }).question ?? "")}</b>
                  <br />
                  {t("chatRow", { status: r.status, s: r.latency_ms ? (r.latency_ms / 1000).toFixed(1) : "—", cost: Number(r.cost_usd).toFixed(4), images: String(r.usage?.images ?? "—"), tokens: r.usage ? `${r.usage.input}/${r.usage.cached}/${r.usage.output}` : "—" })}
                  {r.answer ? (
                    <details className="mt-1">
                      <summary className="cursor-pointer font-semibold">{t("showAnswer", { n: r.answer.length })}</summary>
                      <p className="mt-1 whitespace-pre-wrap">{r.answer}</p>
                    </details>
                  ) : null}
                </li>
              ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}

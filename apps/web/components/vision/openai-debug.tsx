import { POINTS_KEYS, POINTS_MAX, POINTS_NAMES, qualityControl, reliabilityIndicators, scanBias, type OpenAiEvalV2, type StoredOpenAiReview } from "@playnex/core";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { MONTHLY_BUDGET_USD, monthUsage } from "@/lib/ai-openai";
import { sheetPaths } from "@/lib/vision-visual";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;
type Call = {
  id: string;
  task: string;
  model: string;
  status: string;
  error: string | null;
  input_tokens: number;
  cached_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  images: number;
  cost_usd: number | string;
  latency_ms: number | null;
  request: Record<string, unknown> | null;
  created_at: string;
};

const usd = (n: number) => `${n.toFixed(4)} USD`;
type Integrity = { version: number | null; chars_saved: number; chars_sent: number; sha256_saved: string | null; sha256_sent: string; intact: boolean; text: string };

/**
 * Debug Lab · OpenAI: modelo, fotogramas enviados, mediciones, memoria recuperada, instrucciones,
 * puntos por apartado con su justificación y confianza, coste del análisis y consumo del mes.
 * Solo lo ve el equipo (ai_calls tiene RLS de equipo).
 */
export async function OpenAiDebug({ supabase, analysisId, keyframesPath, review }: { supabase: DB; analysisId: string; keyframesPath: string | null; review: StoredOpenAiReview | null }) {
  const t = await getTranslations("Vision.validate.openai");
  const [{ data: callRows }, month, { data: jobRow }, { data: mainResp }, { data: metricRows }, { data: bioRow }, { data: anaRow }] = await Promise.all([
    supabase.from("ai_calls").select("id, task, model, status, error, input_tokens, cached_tokens, cache_write_tokens, output_tokens, reasoning_tokens, images, cost_usd, latency_ms, request, created_at").eq("analysis_id", analysisId).order("created_at"),
    monthUsage(supabase).catch(() => ({ cost: 0, calls: 0 })),
    supabase.from("vision_ai_jobs").select("status, stage, attempts, error_code, error_message, perf, created_at, started_at, completed_at").eq("analysis_id", analysisId).maybeSingle(),
    supabase.from("ai_calls").select("response, request").eq("analysis_id", analysisId).eq("task", "vision_review").eq("status", "ok").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("vision_metrics").select("kind").eq("analysis_id", analysisId),
    supabase.from("vision_biomech_results").select("confidence, result").eq("analysis_id", analysisId).maybeSingle(),
    supabase.from("vision_analyses").select("contact_t, vision_videos(width, height, duration_seconds)").eq("id", analysisId).maybeSingle(),
  ]);
  const raw = (mainResp?.response ?? null) as Record<string, unknown> | null;
  const isV2 = Boolean(raw && Array.isArray((raw as { errors?: unknown }).errors) && (raw as { errors: { id?: string }[] }).errors.every((e) => typeof e.id === "string") && (raw as { card?: unknown }).card);
  const v2 = isV2 ? (raw as unknown as OpenAiEvalV2) : null;
  const qc = v2 ? qualityControl(v2) : [];
  const vidInfo = (anaRow?.vision_videos ?? null) as unknown as { width: number | null; height: number | null; duration_seconds: number | null } | null;
  const engine = bioRow ? { confidence: Number(bioRow.confidence), factors: ((bioRow.result as { confidenceFactors?: Record<string, number> } | null)?.confidenceFactors ?? {}) as Record<string, number> } : null;
  const rel = review ? reliabilityIndicators({ review: review as never, metrics: (metricRows ?? []) as { kind: string }[], engine }) : null;
  const sentInstr = String((mainResp?.request as { instructions?: string } | null)?.instructions ?? "");
  const bias = sentInstr ? scanBias(sentInstr) : [];
  const noDeduct = v2 ? v2.errors.filter((e) => (e.deducted ?? 0) <= 0 && !e.secondary.some((x) => (x.deducted ?? 0) > 0)) : [];
  const pctv = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `${Math.round(x * 100)} %`);
  type Perf = {
    client?: { video_duration_s?: number; fps?: number; original_frames?: number; planned_frames?: number; sent_frames?: number; duplicate_frames?: number; frames_ms?: number; mediapipe_ms?: number; upload_ms?: number; frame_labels?: string[] } | null;
    server?: { memory_ms?: number; prepare_ms?: number; create_ms?: number; openai_ms?: number | null; collect_ms?: number; save_ms?: number; total_ms?: number | null; tokens?: { input: number; cached: number; output: number; reasoning: number }; cost_usd?: number; calls?: number; request_id?: string | null; request_bytes?: number; sheets?: number; last_error?: string };
  };
  const job = jobRow as { status: string; stage: string | null; attempts: number; error_code: string | null; error_message: string | null; perf: Perf; created_at: string; started_at: string | null; completed_at: string | null } | null;
  const pc = job?.perf?.client ?? null;
  const ps = job?.perf?.server ?? null;
  const secs = (ms: number | null | undefined) => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(1)} s`);
  const calls = (callRows ?? []) as Call[];
  const total = calls.reduce((a, c) => a + Number(c.cost_usd), 0);
  const main = calls.find((c) => c.task === "vision_review" && c.status === "ok") ?? calls.find((c) => c.task === "vision_review") ?? null;
  const req = (main?.request ?? {}) as {
    instructions?: string;
    stroke_context?: string;
    text?: string;
    images?: string[];
    frames?: number;
    measurements?: { code: string; name: string; value: number; unit: string; kind: string }[];
    vision_instructions?: Integrity;
    owner_instructions?: Integrity;
    context?: { system_chars: number; text_chars: number; est_tokens: number };
    memory?: { profile: string | null; engine: { version: string; spec: boolean; rules: string[] } | null; knowledge: string[]; owner_instructions: boolean; vision_instructions: boolean; corrections: number };
  };
  const signed = await Promise.all(sheetPaths(keyframesPath).map((p) => supabase.storage.from("vision-frames").createSignedUrl(p, 3600).then((r) => r.data?.signedUrl ?? null)));

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{t("title")}</h3>
        <Link href={`/admin/vision/lab?analysis=${analysisId}`} className="text-sm font-bold text-petrol underline" data-testid="open-lab">
          {t("openLab")}
        </Link>
      </div>
      <p className="text-xs text-muted">{t("month", { cost: usd(month.cost), budget: MONTHLY_BUDGET_USD, calls: month.calls })}</p>
      {!calls.length ? (
        <p className="mt-2 text-sm text-muted">{t("none")}</p>
      ) : (
        <>
          <p className="mt-2 text-sm">{t("analysisCost", { cost: usd(total), n: calls.length })}</p>
          <ul className="mt-1 space-y-1 text-xs">
            {calls.map((c) => (
              <li key={c.id} className={c.status === "ok" ? "" : "text-red-600"}>
                <b>{c.task}</b> · {c.model} · {c.status}
                {c.error ? ` (${c.error.slice(0, 160)})` : ""} · {t("tokens", { input: c.input_tokens, cached: c.cached_tokens, written: c.cache_write_tokens ?? 0, output: c.output_tokens, reasoning: c.reasoning_tokens })} · {t("images", { n: c.images })} · {usd(Number(c.cost_usd))}
                {c.latency_ms !== null ? ` · ${(c.latency_ms / 1000).toFixed(1)} s` : ""}
              </li>
            ))}
          </ul>
        </>
      )}

      {job ? (
        <details className="mt-3" open data-testid="perf">
          <summary className="cursor-pointer text-sm font-semibold">{t("perfTitle", { status: job.status, attempts: job.attempts })}</summary>
          <ul className="mt-1 grid gap-x-4 text-xs sm:grid-cols-2">
            <li>{t("perf.duration", { v: pc?.video_duration_s ?? "—" })}</li>
            <li>{t("perf.fps", { v: pc?.fps ?? "—" })}</li>
            <li>{t("perf.originals", { v: pc?.original_frames ?? "—" })}</li>
            <li>{t("perf.sent", { v: pc?.sent_frames ?? "—", planned: pc?.planned_frames ?? "—" })}</li>
            <li>{t("perf.duplicates", { v: pc?.duplicate_frames ?? "—" })}</li>
            <li>{t("perf.mediapipe", { v: secs(pc?.mediapipe_ms) })}</li>
            <li>{t("perf.frames", { v: secs(pc?.frames_ms) })}</li>
            <li>{t("perf.upload", { v: secs(pc?.upload_ms) })}</li>
            <li>{t("perf.memory", { v: secs(ps?.memory_ms) })}</li>
            <li>{t("perf.validate", { v: secs((ps as { validate_ms?: number } | null)?.validate_ms) })}</li>
            <li>{t("perf.create", { v: secs(ps?.create_ms) })}</li>
            <li>{t("perf.openai", { v: secs(ps?.openai_ms) })}</li>
            <li>{t("perf.save", { v: secs(ps?.save_ms) })}</li>
            <li className="font-semibold">{t("perf.total", { v: secs(ps?.total_ms), client: secs((pc?.mediapipe_ms ?? 0) + (pc?.frames_ms ?? 0) + (pc?.upload_ms ?? 0)) })}</li>
            <li>{t("perf.calls", { v: calls.length })}</li>
            <li>{t("perf.tokens", { input: ps?.tokens?.input ?? "—", cached: ps?.tokens?.cached ?? "—", output: ps?.tokens?.output ?? "—", reasoning: ps?.tokens?.reasoning ?? "—" })}</li>
            <li>{t("perf.cost", { v: ps?.cost_usd !== undefined ? usd(ps.cost_usd) : usd(total) })}</li>
            <li>{t("perf.requestId", { v: ps?.request_id ?? "—" })}</li>
            <li>{t("perf.bytes", { v: ps?.request_bytes ? `${Math.round(ps.request_bytes / 1024)} KB` : "—" })}</li>
          </ul>
          {job.error_code ? <p className="mt-1 text-xs text-red-700">{t("perf.error", { code: job.error_code, message: job.error_message ?? "" })}</p> : null}
          {ps?.last_error ? <p className="mt-1 text-xs text-red-700">{ps.last_error}</p> : null}
          {pc?.frame_labels?.length ? <p className="mt-1 text-[11px] text-muted">{t("perf.labels", { v: pc.frame_labels.join(" · ") })}</p> : null}
        </details>
      ) : null}

      <details className="mt-3" data-testid="audit-video">
        <summary className="cursor-pointer text-sm font-semibold">{t("videoInfo")}</summary>
        <ul className="mt-1 text-xs">
          <li>{t("vi.resolution", { w: vidInfo?.width ?? "—", h: vidInfo?.height ?? "—" })}</li>
          <li>{t("vi.cell", { w: 280, h: vidInfo?.width && vidInfo?.height ? Math.round((280 * vidInfo.height) / vidInfo.width) : "—" })}</li>
          <li>{t("vi.impact", { v: anaRow?.contact_t ?? "—" })}</li>
          <li>{t("vi.version", { v: String((mainResp?.request as { version?: string } | null)?.version ?? (review as { schema?: string } | null)?.schema ?? "v1"), engine: (req.memory?.engine?.version ?? "—"), instr: String((req.vision_instructions as { version?: number } | undefined)?.version ?? "—") })}</li>
        </ul>
      </details>

      {rel ? (
        <details className="mt-2" data-testid="audit-reliability">
          <summary className="cursor-pointer text-sm font-semibold">{t("reliability")}</summary>
          <ul className="mt-1 space-y-0.5 text-xs">
            <li>{t("rel.visual", { v: pctv(rel.visual) })}</li>
            <li>{t("rel.coverage", { v: pctv(rel.coverage), valid: rel.coverageCounts.valid, measured: rel.coverageCounts.measured, total: rel.coverageCounts.total })}</li>
            <li>{t("rel.recording", { q: rel.recording.quality, opt: String(rel.recording.optimal ?? "—"), vis: pctv(rel.recording.visibility) })}</li>
            <li>{t("rel.observations", { min: pctv(rel.observations?.min), mean: pctv(rel.observations?.mean), n: rel.observations?.n ?? 0 })}</li>
            <li>{t("rel.weighted", { v: pctv(rel.weighted) })}</li>
            <li>{t("rel.engine", { v: pctv(rel.engine) })}</li>
          </ul>
          <p className="mt-1 text-[11px] text-muted">{t("rel.note")}</p>
        </details>
      ) : null}

      {review ? (
        <details className="mt-2" open data-testid="audit-table">
          <summary className="cursor-pointer text-sm font-semibold">{t("auditTable")}</summary>
          <div className="mt-1 overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-ink/10">
                  <th className="p-1">{t("at.section")}</th>
                  <th className="p-1">{t("at.max")}</th>
                  <th className="p-1">{t("at.got")}</th>
                  <th className="p-1">{t("at.norm")}</th>
                  <th className="p-1">{t("at.positives")}</th>
                  <th className="p-1">{t("at.deficiencies")}</th>
                  <th className="p-1">{t("at.limitations")}</th>
                  <th className="p-1">{t("at.penalties")}</th>
                  <th className="p-1">{t("at.gap")}</th>
                  <th className="p-1">{t("at.conf")}</th>
                </tr>
              </thead>
              <tbody>
                {POINTS_KEYS.map((k) => {
                  const got = review.total.byKey[k];
                  const sec = v2?.points[k];
                  const pen = v2 ? v2.errors.filter((e) => e.primary === k && (e.deducted ?? 0) > 0).map((e) => `${e.id} −${e.deducted}`).concat(v2.errors.flatMap((e) => e.secondary.filter((x) => x.section === k && (x.deducted ?? 0) > 0).map((x) => `${e.id} −${x.deducted} (2.º)`))) : [];
                  return (
                    <tr key={k} className="border-b border-ink/5 align-top">
                      <td className="p-1 font-semibold">{POINTS_NAMES[k]}</td>
                      <td className="p-1">{POINTS_MAX[k]}</td>
                      <td className="p-1">{got ?? "—"}</td>
                      <td className="p-1">{got === null ? "—" : `${((got / POINTS_MAX[k]) * 10).toFixed(1)}/10`}</td>
                      <td className="p-1">{sec ? sec.positives.join(" · ") || "—" : t("at.v1")}</td>
                      <td className="p-1">{sec ? sec.deficiencies.join(", ") || "—" : "—"}</td>
                      <td className="p-1">{sec?.limitations || "—"}</td>
                      <td className="p-1">{pen.join(", ") || "—"}</td>
                      <td className="p-1">{sec?.missing_for_higher || review.points[k]?.justification || "—"}</td>
                      <td className="p-1">{pctv(review.points[k]?.confidence)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!v2 ? <p className="mt-1 text-[11px] text-muted">{t("at.v1Note")}</p> : null}
        </details>
      ) : null}

      {v2 ? (
        <details className="mt-2" data-testid="audit-errors">
          <summary className="cursor-pointer text-sm font-semibold">{t("errorsTitle", { n: v2.errors.length })}</summary>
          <ul className="mt-1 space-y-1 text-[11px]">
            {v2.errors.map((e) => (
              <li key={e.id} className="rounded bg-mist/60 p-1">
                <b>{e.id} · {e.name}</b> · {e.kind} · {e.basis} · {e.severity} · {pctv(e.confidence)} · {e.primary} {e.deducted !== null ? `−${e.deducted}` : ""}
                {e.secondary.length ? ` · ${e.secondary.map((x) => `${x.section} −${x.deducted ?? 0}: ${x.justification}`).join("; ")}` : ""}
                <br />
                {e.observed} · {e.frames.join(", ")} · {e.cause} → {e.consequence}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <details className="mt-2" data-testid="audit-qc">
        <summary className="cursor-pointer text-sm font-semibold">{t("qcTitle", { n: qc.length })}</summary>
        {v2 ? (
          qc.length ? (
            <ul className="mt-1 text-[11px]">
              {qc.map((q, i) => (
                <li key={i}>
                  {t(`qc.${q.code}`)} · {q.section ?? "—"} · {q.errorId ?? "—"} {q.points !== null ? `· ${q.points}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[11px]">{t("qcNone")}</p>
          )
        ) : (
          <p className="mt-1 text-[11px] text-muted">{t("qcV1")}</p>
        )}
        {raw ? (
          <p className="mt-1 text-[11px]">
            {t("contradictions", { n: ((raw.checks as { verdict: string }[] | undefined) ?? []).filter((c) => c.verdict === "wrong").length, unclear: ((raw.checks as { verdict: string }[] | undefined) ?? []).filter((c) => c.verdict === "unclear").length })}
          </p>
        ) : null}
      </details>

      <details className="mt-2" data-testid="audit-neutrality">
        <summary className="cursor-pointer text-sm font-semibold">{t("neutrality.title")}</summary>
        {sentInstr ? (
          bias.length ? (
            <ul className="mt-1 text-[11px] text-red-800">
              {bias.map((b, i) => (
                <li key={i}>
                  ⚠ {b.code}: «{b.sentence}»
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[11px] font-semibold">✓ {t("neutrality.ok")}</p>
          )
        ) : (
          <p className="mt-1 text-[11px] text-muted">{t("neutrality.noRequest")}</p>
        )}
        <p className="mt-1 text-[11px]">{t("neutrality.criteria")}</p>
        {v2 ? (
          <>
            <p className="mt-1 text-[11px] font-semibold">{t("neutrality.noDeduct", { n: noDeduct.length })}</p>
            <ul className="text-[11px]">
              {noDeduct.map((e) => (
                <li key={e.id}>
                  {e.id} · {e.kind} · {e.name}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {raw ? <p className="mt-1 text-[11px]">{t("neutrality.notEvaluable", { v: ((raw.not_evaluable as string[] | undefined) ?? []).join(" · ") || "—" })}</p> : null}
      </details>

      {raw ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold">{t("rawResponse")}</summary>
          <pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-mist/60 p-2 text-[10px]">{JSON.stringify(raw, null, 2)}</pre>
        </details>
      ) : null}

      {signed.some(Boolean) ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold">{t("frames", { n: req.frames ?? signed.filter(Boolean).length * 12 })}</summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {signed.map((u, i) =>
              u ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={u} alt={t("sheet", { n: i + 1 })} className="w-full rounded-lg border border-line" />
              ) : null,
            )}
          </div>
        </details>
      ) : null}

      {req.measurements ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold">{t("measurements", { n: req.measurements.length })}</summary>
          <ul className="mt-1 text-xs">
            {req.measurements.map((x) => (
              <li key={x.code}>
                {x.name}: {x.value} {x.unit} ({x.kind})
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {req.memory ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold">{t("memory")}</summary>
          <ul className="mt-1 text-xs">
            <li>{t("memProfile", { v: req.memory.profile ?? "—" })}</li>
            <li>{t("memEngine", { v: req.memory.engine ? `${req.memory.engine.version}${req.memory.engine.spec ? "" : " (sin regla para este golpe)"} · ${req.memory.engine.rules.join(", ") || "—"}` : "—" })}</li>
            <li>{t("memKnowledge", { v: req.memory.knowledge.join(" · ") || "—" })}</li>
            <li>{t("memInstructions", { owner: req.memory.owner_instructions ? "✓" : "—", vision: req.memory.vision_instructions ? "✓" : "—" })}</li>
            <li>{t("memCorrections", { n: req.memory.corrections })}</li>
          </ul>
        </details>
      ) : null}

      {([
        ["vision", req.vision_instructions],
        ["owner", req.owner_instructions],
      ] as const).map(([k, x]) =>
        x ? (
          <details key={k} className="mt-2" data-testid={`integrity-${k}`}>
            <summary className="cursor-pointer text-sm font-semibold">
              {x.intact ? "✓ " : "✗ "}
              {t(k === "vision" ? "visionInstr" : "ownerInstr")} · {t("integrity", { saved: x.chars_saved.toLocaleString("es-ES"), sent: x.chars_sent.toLocaleString("es-ES"), version: x.version ?? "—", state: x.intact ? t("intact") : t("notIntact") })}
            </summary>
            <p className="mt-1 break-all text-[11px] text-muted">{t("hashes", { saved: x.sha256_saved ?? "—", sent: x.sha256_sent })}</p>
            <pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-mist/60 p-2 text-[11px]">{x.text || t("emptyText")}</pre>
          </details>
        ) : null,
      )}
      {req.context ? <p className="mt-1 text-xs text-muted">{t("context", { system: req.context.system_chars.toLocaleString("es-ES"), text: req.context.text_chars.toLocaleString("es-ES"), tokens: req.context.est_tokens.toLocaleString("es-ES") })}</p> : null}

      {req.instructions || req.text ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold">{t("prompt")}</summary>
          <pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-mist/60 p-2 text-[11px]">{`${req.instructions ?? ""}\n\n——— ${t("cacheMark", { n: 1 })} ———\n\n${req.stroke_context ? `${req.stroke_context}\n\n——— ${t("cacheMark", { n: 2 })} ———\n\n` : ""}${req.text ?? ""}`}</pre>
        </details>
      ) : null}

      {review ? (
        <div className="mt-3">
          <p className="text-sm font-semibold">
            {t("points", { sum: review.total.sum, max: review.total.maxEvaluated, score: review.total.score100 === null ? "—" : review.total.score100 })} · {t("confidence", { pct: Math.round(review.overall_confidence * 100) })}
          </p>
          <ul className="mt-1 space-y-2 text-xs">
            {POINTS_KEYS.map((k) => {
              const e = review.points[k];
              const v = review.total.byKey[k];
              return (
                <li key={k} className="rounded-lg bg-mist/60 p-2">
                  <b>
                    {POINTS_NAMES[k]}: {v === null ? t("notEvaluable") : `${v}/${POINTS_MAX[k]}`}
                  </b>{" "}
                  · {t("confidence", { pct: Math.round((e?.confidence ?? 0) * 100) })}
                  {e?.justification ? <p>{e.justification}</p> : null}
                  {e?.evidence.length ? (
                    <ul className="ml-3 list-disc text-muted">
                      {e.evidence.map((x, i) => (
                        <li key={i}>
                          {x.t !== null ? `${x.t} s · ` : ""}
                          {x.observation}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

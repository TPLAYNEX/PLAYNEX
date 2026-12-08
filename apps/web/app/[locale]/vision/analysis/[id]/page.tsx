import { checkPositions, dataWeight, decompressPose, findContact, findContacts, frameAt, improvementArticle, positionScore, strokeCategory, strokeScore, wristPath } from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteVideo } from "@/app/actions/vision";
import { Badge, buttonClass, Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { GlobalToggle } from "@/components/vision/global-toggle";
import { StrokeGuidePanel, type ExplainedCheck, type Movement, type Skeleton } from "@/components/vision/stroke-guide";
import { knowledgeArticles, strokeGuides, type StoredEvaluation, type StoredMetric } from "@/lib/vision";

export default async function AnalysisPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireUser(locale, `/vision/analysis/${id}`);
  const t = await getTranslations("Vision.report");
  const tm = await getTranslations("Vision.metrics");
  const tk = await getTranslations("Vision.analyzer.kindsMetric");
  const tp = await getTranslations("Vision.analyzer.problems");
  const ts = await getTranslations("Vision.admin.strokes");
  const tg = await getTranslations("Vision.guide");
  const tv = await getTranslations("Vision.analyzer.views");
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

  const { data: analysis } = await supabase
    .from("vision_analyses")
    .select("id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player, quality, created_at, pose, pose3d, contact_t, timeline, hits, vision_videos(id, user_id, title, camera_view, kind, storage_path, stroke, stroke_source, stroke_confidence, take_group, in_global, width, height)")
    .eq("id", id)
    .maybeSingle();
  if (!analysis) notFound();
  const [{ data: metricsData }, { data: evalData }] = await Promise.all([
    supabase.from("vision_metrics").select("*").eq("analysis_id", id),
    supabase.from("vision_evaluations").select("*").eq("analysis_id", id).maybeSingle(),
  ]);
  const metrics = (metricsData ?? []) as StoredMetric[];
  const ev = evalData as StoredEvaluation | null;
  const video = analysis.vision_videos as unknown as {
    id: string; user_id: string; title: string | null; camera_view: string; kind: string; storage_path: string | null;
    stroke: string | null; stroke_source: "user" | "detected" | "corrected" | null; stroke_confidence: number | null;
    take_group: string | null; in_global: boolean; width: number | null; height: number | null;
  };

  // Golpe: guía, otras tomas del mismo golpe y posición en el impacto
  const baseGuide = video.stroke ? (await strokeGuides(supabase)).find((g) => g.stroke === video.stroke) : undefined;
  // Si el jugador tiene entrenador y este ha personalizado el golpe, se analiza con su metodología
  const { data: customRows } = video.stroke
    ? await supabase.rpc("vision_custom_guide", { p_player_id: video.user_id, p_stroke: video.stroke })
    : { data: null };
  const custom = ((customRows ?? []) as { coach_name: string; steps: unknown; positions: unknown }[])[0] ?? null;
  const guide = baseGuide && custom ? { ...baseGuide, steps: custom.steps as typeof baseGuide.steps, positions: custom.positions as typeof baseGuide.positions } : baseGuide;
  type TakeRow = { id: string; camera_view: string; take_primary: boolean; vision_analyses: { id: string }[] };
  let takes: TakeRow[] = [];
  if (video.take_group) {
    const { data } = await supabase.from("vision_videos").select("id, camera_view, take_primary, vision_analyses(id)").eq("take_group", video.take_group);
    takes = (data ?? []) as unknown as TakeRow[];
  }
  const groupIds = takes.length ? takes.flatMap((x) => x.vision_analyses.map((a) => a.id)) : [id];
  const { data: contactData } = await supabase.from("vision_metrics").select("code, value, kind, confidence").in("analysis_id", groupIds).or("code.like.contact_%,code.like.swing_%");
  // De todas las tomas, se queda con el dato más fiable de cada medida (medido antes que estimado)
  const rank = (k: string) => (k === "measured" ? 2 : k === "estimated" ? 1 : 0);
  const best = new Map<string, { code: string; value: number | null; kind: "measured" | "estimated" | "not_evaluable"; confidence: number }>();
  for (const m of (contactData ?? []) as { code: string; value: number | null; kind: "measured" | "estimated" | "not_evaluable"; confidence: number }[]) {
    const cur = best.get(m.code);
    if (!cur || rank(m.kind) > rank(cur.kind) || (rank(m.kind) === rank(cur.kind) && Number(m.confidence) > Number(cur.confidence))) best.set(m.code, m);
  }
  // Posición biomecánica: solo para entrenadores/clubes y sus alumnos; el entrenador decide si cuenta en la nota
  const { data: posRows } = await supabase.rpc("vision_position_settings", { p_player_id: video.user_id });
  const pos = ((posRows ?? []) as { enabled: boolean; include_in_score: boolean }[])[0] ?? { enabled: false, include_in_score: false };
  // Explicación de cómo corregir cada punto: primero la del entrenador; si no hay, la memoria base
  const articles = guide ? await knowledgeArticles(supabase) : [];
  const category = video.stroke ? strokeCategory(video.stroke) : null;
  const checks: ExplainedCheck[] = guide
    ? checkPositions(guide.positions, [...best.values()]).map((c) => {
        if (c.improve) return { ...c, explain: { title: tg("coachExplain"), body: c.improve } };
        const a = improvementArticle(articles, c, category);
        return a ? { ...c, explain: { title: a.title, body: a.body } } : c;
      })
    : [];
  const posSummary = positionScore(checks);
  let skeleton: Skeleton = null;
  let movementPath: { t: number; x: number; y: number }[] = [];
  const unitOf: Record<string, string> = { swing_preparation_s: "s", swing_speed: "×/s", swing_amplitude: "×", swing_follow: "×", swing_transfer: "×" };
  if (analysis.contact_t !== null && analysis.pose) {
    const frames = decompressPose(analysis.pose as { t: number; p: number[] | null }[]);
    const f = frameAt(frames, Number(analysis.contact_t));
    if (f?.lm) {
      const w = video.width ?? 16;
      const h = video.height ?? 9;
      const world = Array.isArray(analysis.pose3d) && analysis.pose3d.length === 33 ? (analysis.pose3d as number[][]) : null;
      skeleton = { points: f.lm, aspect: w / h, arm: findContact(frames, w, h)?.arm ?? null, world };
      // Movimiento: trayectoria de la muñeca alrededor del golpe representativo
      const cs = findContacts(frames, w, h);
      const rep = cs.reduce<(typeof cs)[number] | null>((a, c) => (!a || Math.abs(c.t - Number(analysis.contact_t)) < Math.abs(a.t - Number(analysis.contact_t)) ? c : a), null);
      if (rep) movementPath = wristPath(frames, rep);
    }
  }
  const swing = [...best.values()].filter((m) => m.code.startsWith("swing_"));
  const movement: Movement = swing.length || movementPath.length
    ? { metrics: swing.map((m) => ({ code: m.code, value: m.value === null ? null : Number(m.value), unit: unitOf[m.code] ?? "", kind: m.kind })), path: movementPath }
    : null;
  const strokeNote = strokeScore(ev?.overall === null || ev?.overall === undefined ? null : Number(ev.overall), pos.enabled ? posSummary.score : null, pos.enabled && pos.include_in_score);
  const seconds = (Array.isArray(analysis.timeline) ? analysis.timeline : []) as { s: number; visible: number; hits: number; knee: number | null }[];
  const quality = analysis.quality as { usable?: boolean; problems?: string[] };
  // Avisos informativos (ya no hay duración ni calidad mínimas)
  const notices = (quality.problems ?? []).filter((p) => p !== "too_short");
  let videoUrl: string | null = null;
  if (video.storage_path) {
    const { data } = await supabase.storage.from("vision-videos").createSignedUrl(video.storage_path, 3600);
    videoUrl = data?.signedUrl ?? null;
  }
  const kindTone = (k: string) => (k === "measured" ? "success" : k === "estimated" ? "warning" : "neutral");

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link href="/vision" className="text-sm font-semibold text-muted hover:text-ink">
        ← PLAYNEX Vision
      </Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight text-petrol">{video.title || t("title")}</h1>
      <p className="mt-1 text-sm text-muted">
        {t("meta", { frames: analysis.frames_with_player, total: analysis.frames_analyzed })} · {t(`views.${video.camera_view}` as "views.back")}
      </p>

      <div className="mt-4">
        <GlobalToggle videoId={video.id} inGlobal={video.in_global} />
      </div>

      {seconds.length ? (
        <Card className="mt-6" data-testid="vision-timeline">
          <h2 className="font-bold">{tg("videoGeneral")}</h2>
          <p className="mt-1 text-sm text-muted">
            {tg("videoSummary", { seconds: seconds.length, hits: analysis.hits ?? 0, visible: Math.round((seconds.reduce((a, x) => a + x.visible, 0) / seconds.length) * 100) })}
          </p>
          <div className="mt-4 flex h-24 items-end gap-px overflow-x-auto" role="img" aria-label={tg("timelineLabel")}>
            {seconds.map((x) => (
              <div key={x.s} className="flex min-w-[6px] flex-1 flex-col items-center justify-end" title={`${x.s}s · ${Math.round(x.visible * 100)} %${x.hits ? ` · ${x.hits}` : ""}`}>
                {x.hits ? <span className="mb-0.5 h-2 w-2 rounded-full bg-brand" /> : null}
                <div className="w-full rounded-t bg-petrol/70" style={{ height: `${Math.max(2, x.visible * 80)}px` }} />
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">{tg("timelineLegend")}</p>
        </Card>
      ) : null}

      {video.stroke ? (
        <Card className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-black text-petrol" data-testid="vision-stroke">
              {ts(video.stroke as "derecha")}
            </h2>
            <span className="text-xs text-muted">
              {video.stroke_source === "user"
                ? tg("sourceUser")
                : video.stroke_source === "corrected"
                  ? tg("sourceCorrected")
                  : tg("sourceDetected", { n: Math.round(Number(video.stroke_confidence ?? 0) * 100) })}
            </span>
          </div>
          {takes.length > 1 ? (
            <p className="mt-1 flex flex-wrap gap-2 text-sm">
              {takes.map((x) =>
                x.vision_analyses[0] ? (
                  x.vision_analyses[0].id === id ? (
                    <span key={x.id} className="rounded-full bg-petrol px-3 py-1 text-white">{tv(x.camera_view as "back")}</span>
                  ) : (
                    <Link key={x.id} href={`/vision/analysis/${x.vision_analyses[0].id}`} className="rounded-full bg-mist px-3 py-1 hover:bg-mist/70">
                      {tv(x.camera_view as "back")}
                    </Link>
                  )
                ) : null,
              )}
            </p>
          ) : null}
          <div className="mt-3 rounded-xl bg-mist p-3" data-testid="vision-stroke-score">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">{tg("strokeScore")}</p>
            <p className="text-4xl font-black text-petrol">
              {strokeNote === null ? "—" : nf.format(strokeNote)}
              <span className="text-base text-muted"> /10</span>
            </p>
            <p className="text-xs text-muted">
              {pos.enabled && pos.include_in_score && posSummary.score !== null
                ? tg("strokeScoreWithPosition", { base: ev?.overall === null || ev?.overall === undefined ? "—" : nf.format(Number(ev.overall)), position: nf.format(posSummary.score) })
                : custom
                  ? tg("strokeScoreCoach")
                  : tg("strokeScoreBase")}
            </p>
          </div>
          {custom ? <p className="mt-2 rounded-xl bg-brand/15 p-2 text-xs font-semibold">{tg("customByCoach", { name: custom.coach_name })}</p> : null}
          {guide ? (
            <div className="mt-4">
              <StrokeGuidePanel
                steps={guide.steps}
                checks={checks}
                skeleton={skeleton}
                draft={guide.status === "draft"}
                positionEnabled={pos.enabled}
                movement={movement}
              />
            </div>
          ) : null}
        </Card>
      ) : null}

      {notices.length ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">{t("lowQuality")}</p>
          <ul className="mt-1 list-disc pl-5">
            {notices.map((p) => (
              <li key={p}>{tp(p as "no_player")}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {ev ? (
        <Card className="mt-6" data-testid="vision-evaluation">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("overall")}</p>
              <p className="text-5xl font-black text-petrol">
                {ev.overall !== null ? nf.format(Number(ev.overall)) : "—"}
                <span className="text-lg text-muted"> /10</span>
              </p>
            </div>
            <p className="max-w-xs text-right text-xs text-muted">
              {t("confidence", { n: Math.round(Number(ev.confidence) * 100) })}
            </p>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {ev.areas.map((a) => (
              <div key={a.code} className="rounded-xl bg-mist p-3">
                <p className="text-sm font-semibold">{a.name}</p>
                <p className="text-2xl font-black">{a.score !== null ? nf.format(Number(a.score)) : <span className="text-base text-muted">{t("notEvaluable")}</span>}</p>
                <p className="text-xs text-muted">{t("indicatorsCount", { n: a.evaluated, total: a.total })}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <h2 className="font-bold">{t("strengths")}</h2>
              {ev.strengths.length ? (
                <ul className="mt-1 list-disc pl-5 text-sm">{ev.strengths.map((s) => <li key={s.indicator}>{s.label}</li>)}</ul>
              ) : (
                <p className="text-sm text-muted">{t("none")}</p>
              )}
            </div>
            <div>
              <h2 className="font-bold">{t("issues")}</h2>
              {ev.issues.length ? (
                <ol className="mt-1 list-decimal pl-5 text-sm">{ev.issues.map((s) => <li key={s.indicator}>{s.label}</li>)}</ol>
              ) : (
                <p className="text-sm text-muted">{t("none")}</p>
              )}
            </div>
          </div>
          <p className="mt-4 text-xs text-muted">{t("disclaimer")}</p>
        </Card>
      ) : null}

      <Card className="mt-4">
        <h2 className="font-bold">{t("evidence")}</h2>
        <p className="mt-1 text-xs text-muted">{t("evidenceHelp")}</p>
        <ul className="mt-2 divide-y divide-ink/10 text-sm" data-testid="vision-metrics">
          {metrics.map((m) => {
            const weight = m.value === null ? 0 : dataWeight({ kind: m.kind, confidence: Number(m.confidence) });
            return (
              <li key={m.code}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-start gap-2 py-2">
                    <span
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-petrol text-sm font-black text-white group-open:bg-brand group-open:text-ink"
                      aria-hidden="true"
                    >
                      <span className="group-open:hidden">+</span>
                      <span className="hidden group-open:inline">−</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      {tm(`${m.code}.name` as "knee_flexion_p90.name")}
                      {m.note ? <span className="block text-xs text-muted">{m.note}</span> : null}
                    </span>
                    <span className="text-right">
                      <span className="block font-bold">{m.value === null ? "—" : `${nf.format(Number(m.value))} ${m.unit}`}</span>
                      <Badge tone={kindTone(m.kind)}>{tk(m.kind)}</Badge>
                      <span className={cn("block text-xs", Number(m.confidence) < 0.4 && "text-muted")}>
                        {t("confidenceShort")}: {Math.round(Number(m.confidence) * 100)} %
                      </span>
                    </span>
                  </summary>
                  <div className="mb-3 ml-8 space-y-2 rounded-xl bg-mist p-3 text-sm">
                    <p>{tm(`${m.code}.explain` as "knee_flexion_p90.explain")}</p>
                    <p className="text-muted">{tk(`${m.kind}Explain` as "measuredExplain")}</p>
                    {m.value !== null ? (
                      <p className="text-muted">{t("reliabilityExplain", { n: Math.round(Number(m.confidence) * 100) })}</p>
                    ) : null}
                    {m.value !== null && weight < 1 ? <p className="font-semibold">{t("weightReduced", { n: Math.round(weight * 100) })}</p> : null}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-muted">
          {t("tech", { model: analysis.model, mv: analysis.model_version, av: analysis.algorithm_version })}
        </p>
      </Card>

      {videoUrl ? (
        <Card className="mt-4">
          <h2 className="font-bold">{t("video")}</h2>
          <video src={videoUrl} controls playsInline className="mt-2 w-full rounded-xl bg-ink" />
        </Card>
      ) : null}

      <form action={deleteVideo} className="mt-6">
        <input type="hidden" name="id" value={video.id} />
        <button type="submit" className={`${buttonClass.secondary} text-red-700`}>
          {t("delete")}
        </button>
      </form>
    </main>
  );
}

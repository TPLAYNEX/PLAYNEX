import { needsStrokeWarning, strokeIdentity, RETIRED_AREAS, SCORE_BANDS, evaluate, type BiomechResult, type Measurement, reliability, metricMoment, MOMENT_ORDER, scoreBand, checkPositions, decompressPose, findContact, findContacts, frameAt, improvementArticle, positionScore, strokeCategory, strokeScore, wristPath } from "@playnex/core";
import { STROKES } from "@playnex/validation";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteVideo } from "@/app/actions/vision";
import { Badge, buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getPlatformRole, requireUser } from "@/lib/auth";
import { AnalysisResult } from "@/components/vision/analysis-result";
import { buildResult } from "@/lib/vision-result";
import { GlobalToggle } from "@/components/vision/global-toggle";
import { BiomechCard } from "@/components/vision/biomech-card";
import { GnoReport } from "@/components/vision/gno-report";
import { parseStoredReview, strokeProfile } from "@/lib/vision-visual";
import { AiStrokeComplement, AiStrokeSummary } from "@/components/vision/ai-stroke-review";
import { aiConfig } from "@/lib/ai-openai";
import { recoverFromStoredReview } from "@/lib/vision-finish";
import { AnalysisProgress } from "@/components/vision/analysis-progress";
import { StrokeCheckGate } from "@/components/vision/stroke-check-gate";
import { AnalysisCorrection } from "@/components/vision/analysis-correction";
import { StrokeGuidePanel, type ExplainedCheck, type Movement, type Skeleton } from "@/components/vision/stroke-guide";
import { knowledgeArticles, strokeGuides, type StoredEvaluation, type StoredMetric } from "@/lib/vision";

/** Colores de la rúbrica: rojo, naranja, amarillo y verde. */
const BAND_COLOR = { improve: "#f87171", acceptable: "#fb923c", good: "#facc15", pro: "#3ef0b0" } as const;

export default async function AnalysisPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  // La nota del golpe se da SIN la posición biomecánica; se puede incluir con la opción de debajo
  // Sin «Incluir biomecánica en la nota»: la nota es la del motor GNOHUB
  const withPosition = false;
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireUser(locale, `/vision/analysis/${id}`);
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
    .select("id, video_id, stroke, laterality, perspective_deg, superseded_by, reused_from, keyframes_path, model, model_version, algorithm_version, frames_analyzed, frames_with_player, quality, created_at, pose, contact_t, impact_frame_path, vision_videos(id, user_id, title, camera_view, kind, storage_path, stroke, laterality, perspective_deg, stroke_source, stroke_confidence, take_group, in_global, width, height)")
    .eq("id", id)
    .maybeSingle();
  if (!analysis) notFound();
  // Evaluación con OpenAI en segundo plano: mientras no haya terminado se enseña su progreso real
  const { data: job } = await supabase.from("vision_ai_jobs").select("status, stage, attempts, error_code, error_message").eq("analysis_id", id).maybeSingle();
  const pending = job && job.status !== "completed";
  // Recuperación sin coste: evaluación de OpenAI guardada pero no usada en la nota (análisis antiguos)
  if (!pending) await recoverFromStoredReview(supabase, user.id, id).catch(() => false);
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
  // Golpe con el que se evaluó ESTE análisis (si después se corrigió, el del vídeo es el nuevo)
  if (analysis.stroke) video.stroke = analysis.stroke as string;
  const supersededBy = (analysis.superseded_by as string | null) ?? null;
  // Corregir datos (golpe, mano, perspectiva) o volver a evaluar: en TODOS los análisis del propio
  // jugador que conserven los fotogramas, haya o no aviso de la IA. El original se conserva.
  const vx = video as unknown as { laterality: "right" | "left" | null; perspective_deg: number | null };
  const correction =
    !supersededBy && video.user_id === user.id && analysis.keyframes_path && video.stroke
      ? {
          analysisId: id,
          strokes: STROKES.map((c) => ({ code: c, name: ts(c as "derecha") })),
          current: {
            stroke: video.stroke,
            laterality: ((analysis.laterality as "right" | "left" | null) ?? vx.laterality ?? null),
            perspectiveDeg: ((analysis.perspective_deg as number | null) ?? vx.perspective_deg ?? null),
          },
          suggestedStroke: null as string | null,
        }
      : null;
  const supersededBox = supersededBy ? (
    <div className="mb-4 rounded-2xl border border-brand/40 bg-brand/10 p-4 text-sm" data-testid="analysis-superseded">
      <p className="font-bold">{t("superseded.title")}</p>
      <p>{t("superseded.text")}</p>
      <Link href={`/vision/analysis/${supersededBy}`} className={`${buttonClass.primary} mt-2 inline-block`}>
        {t("superseded.open")}
      </Link>
    </div>
  ) : null;

  // Golpe: guía, otras tomas del mismo golpe y posición en el impacto
  const baseGuide = video.stroke ? (await strokeGuides(supabase)).find((g) => g.stroke === video.stroke) : undefined;
  // Si el jugador tiene entrenador y este ha personalizado el golpe, se analiza con su metodología
  const { data: customRows } = video.stroke
    ? await supabase.rpc("vision_custom_guide", { p_player_id: video.user_id, p_stroke: video.stroke })
    : { data: null };
  const custom = ((customRows ?? []) as { coach_name: string; steps: unknown; positions: unknown; objective: string | null }[])[0] ?? null;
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
  const articles = guide || ev?.issues.length ? await knowledgeArticles(supabase) : [];
  const category = video.stroke ? strokeCategory(video.stroke) : null;
  const checks: ExplainedCheck[] = guide
    ? checkPositions(guide.positions, [...best.values()]).map((c) => {
        if (c.improve) return { ...c, explain: { title: tg("coachExplain"), body: c.improve } };
        const a = improvementArticle(articles, c, category);
        return a ? { ...c, explain: { title: a.title, body: a.body } } : c;
      })
    : [];
  const posSummary = positionScore(checks);
  // Foto del momento del golpe (enlace temporal)
  let photoUrl: string | null = null;
  if (analysis.impact_frame_path) {
    const { data: signed } = await supabase.storage.from("vision-frames").createSignedUrl(analysis.impact_frame_path as string, 3600);
    photoUrl = signed?.signedUrl ?? null;
  }
  let skeleton: Skeleton = null;
  let movementPath: { t: number; x: number; y: number }[] = [];
  const unitOf: Record<string, string> = { swing_preparation_s: "s", swing_speed: "×/s", swing_amplitude: "×", swing_follow: "×", swing_transfer: "×", swing_chain: "%" };
  if (analysis.contact_t !== null && analysis.pose) {
    const frames = decompressPose(analysis.pose as { t: number; p: number[] | null }[]);
    const f = frameAt(frames, Number(analysis.contact_t));
    if (f?.lm) {
      const w = video.width ?? 16;
      const h = video.height ?? 9;
      skeleton = { points: f.lm, aspect: w / h, arm: findContact(frames, w, h)?.arm ?? null, photoUrl };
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
  const baseNote = ev?.overall === null || ev?.overall === undefined ? null : Number(ev.overall);
  const canAddPosition = pos.enabled && posSummary.score !== null;
  const strokeNote = strokeScore(baseNote, canAddPosition ? posSummary.score : null, canAddPosition && withPosition);
  const band = scoreBand(strokeNote);
  // «Lo que más conviene trabajar»: qué dice la metodología de cada punto. Y la escala de cada dato,
  // para enseñar su rango correcto e ideal en «Datos en los que se basa»
  let metricOf = new Map<string, string>();
  if (ev) {
    const { data: meth } = await supabase.from("vision_methodologies").select("config").eq("id", ev.methodology_id).maybeSingle();
    const cfg = meth?.config as { indicators?: { code: string; metric: string }[] } | undefined;
    metricOf = new Map((cfg?.indicators ?? []).map((i) => [i.code, i.metric]));
  }
  // Rango del dato: el de la guía del golpe (si la guía lo comprueba) o el de la metodología
  const fmtRange = (r: { min?: number; max?: number }, unit: string) => {
    const u = unit ? ` ${unit}` : "";
    if (r.min !== undefined && r.max !== undefined) return `${nf.format(r.min)}–${nf.format(r.max)}${u}`;
    if (r.min !== undefined) return `≥ ${nf.format(r.min)}${u}`;
    if (r.max !== undefined) return `≤ ${nf.format(r.max)}${u}`;
    return "";
  };
  // Rango del dato: SOLO si está validado con datos (GNOHUB: nada de rangos arbitrarios como
  // referencia universal). Hoy no hay ninguno validado; se irán añadiendo con datos de profesionales.
  const { data: validRanges } = video.stroke
    ? await supabase
        .from("vision_reference_ranges")
        .select("variable, min_value, max_value, population, sample_size")
        .eq("stroke", video.stroke)
        .eq("status", "validated")
    : { data: [] };
  const targetOf = (code: string, _value: number, unit: string): { correct: string; ideal: string | null } | null => {
    const r = (validRanges ?? []).find((x) => x.variable === code);
    if (!r) return null;
    const range = fmtRange({ min: r.min_value === null ? undefined : Number(r.min_value), max: r.max_value === null ? undefined : Number(r.max_value) }, unit);
    return { correct: `${range} (${t(`population.${r.population}`)}, n = ${r.sample_size})`, ideal: null };
  };
  // Fiabilidad de la nota (cuántos parámetros se han podido medir) y, si hay varias tomas del mismo
  // golpe, la nota de cada toma por separado (la guardada es la conjunta, con la de lado pesando más)
  const evReliability = ev ? reliability(ev) : null;
  type TakeNote = { view: string; overall: number | null; pct: number; evaluated: number; total: number };
  let takeNotes: TakeNote[] = [];
  if (ev && takes.length > 1) {
    const { data: meth } = await supabase.from("vision_methodologies").select("config").eq("id", ev.methodology_id).maybeSingle();
    const cfg = meth?.config as Parameters<typeof evaluate>[1] | undefined;
    if (cfg) {
      const { data: all } = await supabase.from("vision_metrics").select("analysis_id, code, value, unit, kind, confidence, frames").in("analysis_id", groupIds);
      type Row = { analysis_id: string; code: string; value: number | null; unit: string; kind: "measured" | "estimated" | "not_evaluable"; confidence: number; frames: number };
      const order = ["side", "back", "front"];
      takeNotes = takes
        .filter((tk) => tk.vision_analyses[0])
        .sort((a, b) => order.indexOf(a.camera_view) - order.indexOf(b.camera_view))
        .map((tk) => {
          const aid = tk.vision_analyses[0]!.id;
          const ms = ((all ?? []) as Row[])
            .filter((m) => m.analysis_id === aid)
            .map((m) => ({ code: m.code, value: m.value === null ? null : Number(m.value), unit: m.unit, kind: m.kind, confidence: Number(m.confidence), frames: m.frames }));
          const e = evaluate(ms, cfg);
          return { view: tk.camera_view, overall: e.overall, ...reliability(e) };
        });
    }
  }
  const quality = analysis.quality as { usable?: boolean; problems?: string[] };
  // Avisos informativos (ya no hay duración ni calidad mínimas)
  const notices = (quality.problems ?? []).filter((p) => p !== "too_short");
  let videoUrl: string | null = null;
  if (video.storage_path) {
    const { data } = await supabase.storage.from("vision-videos").createSignedUrl(video.storage_path, 3600);
    videoUrl = data?.signedUrl ?? null;
  }
  // IA (Claude), si está activada: el complemento se genera solo y el resumen con el botón.
  // Lo ya generado se muestra guardado.
  const aiOn = Boolean(aiConfig());
  const { data: aiRows } = aiOn ? await supabase.from("ai_analysis_reviews").select("kind, content").eq("analysis_id", id) : { data: null };
  const aiText = (k: string) => ((aiRows ?? []) as { kind: string; content: string }[]).find((r) => r.kind === k)?.content ?? null;
  // Revisión GNOHUB (fases, segmentos, errores con confianza) y el perfil del golpe
  const gnoReview = parseStoredReview(aiText("visual")).gno;
  const gnoProfile = gnoReview && video.stroke ? await strokeProfile(supabase, video.stroke) : null;
  // Resultado del motor biomecánico (medición + evaluación deterministas)
  const { data: bioRow } = await supabase.from("vision_biomech_results").select("measurement, result").eq("analysis_id", id).maybeSingle();
  const bio = bioRow ? { measurement: bioRow.measurement as Measurement, result: bioRow.result as BiomechResult } : null;
  const kindTone = (k: string) => (k === "measured" ? "success" : k === "estimated" ? "warning" : "neutral");

  if (pending && !ev) {
    return (
      <main className="mx-auto w-full max-w-2xl px-6 py-10">
        <AnalysisProgress
          analysisId={id}
          stroke={video.stroke ? ts(video.stroke as "derecha") : ""}
          initial={{ status: job.status, stage: job.stage, attempts: job.attempts, errorCode: job.error_code, errorMessage: job.error_message }}
        />
      </main>
    );
  }

  // PANTALLA NUEVA (análisis evaluados por OpenAI): sencilla, con el chat del análisis
  const { data: visualRow } = await supabase.from("ai_analysis_reviews").select("content").eq("analysis_id", id).eq("kind", "visual").maybeSingle();
  if (ev && visualRow?.content && parseStoredReview(visualRow.content).points) {
    const { data: pub } = await supabase.rpc("ai_public_settings");
    const staff = Boolean(await getPlatformRole(supabase, user.id).catch(() => null));
    const data = buildResult({
      analysisId: id,
      strokeName: video.stroke ? ts(video.stroke as "derecha") : t("title"),
      reviewContent: visualRow.content,
      gno: parseStoredReview(visualRow.content).gno,
      overall: ev.overall === null ? null : Number(ev.overall),
      guideObjective: guide?.objective ?? null,
      bandsSetting: ((pub ?? {}) as { vision_score_bands?: unknown }).vision_score_bands,
      videoUrl,
      photoUrl,
      contactT: analysis.contact_t === null ? null : Number(analysis.contact_t),
    });
    if (data) {
      // Golpe seleccionado frente a golpe visto: si no coinciden, aviso ANTES de la evaluación
      const raw = JSON.parse(visualRow.content) as { identification?: ReturnType<typeof strokeIdentity>; stroke_check?: { verdict?: string; seen_stroke?: string; seen_side?: string }; hand?: string | null };
      const lat = (video as unknown as { laterality: "right" | "left" | null }).laterality ?? null;
      const ident = raw.identification ?? strokeIdentity({ selected: video.stroke, laterality: lat, review: raw, profile: gnoProfile?.title ?? null });
      const result = <AnalysisResult d={data}>
          {gnoReview ? (
            <details className="group mt-4 rounded-3xl border border-brand/25 bg-surface">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5 font-black text-petrol">
                {locale === "es" ? "Ver errores y detalles por fase" : t("phaseDetails")}
                <span className="text-2xl transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="px-2 pb-4">
                <GnoReport review={gnoReview} optimalView={gnoProfile?.optimal_view ?? null} profileTitle={gnoProfile?.title ?? null} />
              </div>
            </details>
          ) : null}
      </AnalysisResult>;
      return (
        <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
          {supersededBox}
          {analysis.reused_from ? (
            <p className="mb-3 text-xs text-muted" data-testid="analysis-reused">
              {t("reusedNote")}
            </p>
          ) : null}
          {needsStrokeWarning(ident) ? (
            <StrokeCheckGate
              correction={
                correction && {
                  ...correction,
                  // Si la IA no reconoce el golpe: se sugiere el mismo golpe del otro lado (derecha ⇄ revés)
                  suggestedStroke: /(^|_)reves($|_)/.test(correction.current.stroke) ? correction.current.stroke.replace(/reves/, "derecha") : /(^|_)derecha($|_)/.test(correction.current.stroke) ? correction.current.stroke.replace(/derecha/, "reves") : null,
                }
              }
              id={{
                selectedName: video.stroke ? ts(video.stroke as "derecha") : t("title"),
                selectedSide: ident.selectedSide,
                handIndicated: ident.handIndicated,
                handSeen: ident.handSeen,
                seenStroke: ident.seenStroke,
                seenSide: ident.seenSide,
                bodySideSelected: ident.bodySideSelected,
                bodySideSeen: ident.bodySideSeen,
                profile: ident.profile ?? gnoProfile?.title ?? null,
                issues: ident.issues,
              }}
            >
              {result}
            </StrokeCheckGate>
          ) : (
            <>
              {result}
              {correction ? (
                <div className="mt-6">
                  <AnalysisCorrection {...correction} />
                </div>
              ) : null}
            </>
          )}
          {guide ? (
            <details className="group mt-6 rounded-3xl border border-brand/25 bg-surface" data-testid="stroke-howto">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5 font-black text-petrol">
                {tg("howTo")}
                <span className="text-2xl transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="px-5 pb-5">
                <StrokeGuidePanel steps={guide.steps} checks={checks} skeleton={skeleton} draft={guide.status === "draft"} positionEnabled={pos.enabled} objective={null} movement={movement} />
              </div>
            </details>
          ) : null}
          {staff ? (
            <p className="mt-4 text-sm">
              <Link href={`/admin/vision/validate/${id}`} className="font-bold text-petrol underline">
                {t("debugLab")}
              </Link>
            </p>
          ) : null}
          <div className="mt-4" data-testid="global-toggle-wrap">
            <GlobalToggle videoId={video.id} inGlobal={video.in_global} />
          </div>
          <form action={deleteVideo} className="mt-6">
            <input type="hidden" name="id" value={video.id} />
            <button type="submit" className={`${buttonClass.secondary} text-red-700`}>
              {t("delete")}
            </button>
          </form>
        </main>
      );
    }
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      {supersededBox}
      {correction ? (
        <div className="mb-6" data-testid="analysis-correction-old">
          <AnalysisCorrection {...correction} />
        </div>
      ) : null}
      {/* De fondo, en toda la página: un fotograma de tu golpe (o la pista si no hay fotograma) */}
      <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- fotograma privado con enlace temporal o ilustración propia */}
        <img src={photoUrl ?? "/images/vision-court.svg"} alt="" className="h-full w-full object-cover opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-b from-paper/30 via-paper/70 to-paper/95" />
      </div>



      {video.stroke ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-2xl font-black text-petrol" data-testid="vision-stroke">
              {ts(video.stroke as "derecha")}
            </h1>
          </div>
          {takes.length > 1 ? (
            <p className="mt-1 flex flex-wrap gap-2 text-sm">
              {takes.map((x) =>
                x.vision_analyses[0] ? (
                  x.vision_analyses[0].id === id ? (
                    <span key={x.id} className="rounded-full bg-petrol px-3 py-1 text-brand-ink">{tv(x.camera_view as "back")}</span>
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
            <p className="text-4xl font-black" style={{ color: band ? BAND_COLOR[band] : undefined }}>
              {strokeNote === null ? "—" : nf.format(strokeNote)}
              <span className="text-base text-muted"> /10</span>
            </p>
            {band ? (
              <p className="mt-1 text-sm font-bold" style={{ color: BAND_COLOR[band] }} data-testid="score-band">
                {tg(`rubric.${band}`)}
              </p>
            ) : null}
            {/* Rúbrica: 1–4 muy mejorable, 5–6 aceptable, 7–8 bueno, 9–10 profesional */}
            <ol className="mt-3 grid grid-cols-4 gap-1.5 text-center text-[11px] font-semibold" aria-label={tg("rubric.title")} data-testid="score-rubric">
              {SCORE_BANDS.map((b) => (
                <li
                  key={b.band}
                  className="rounded-lg px-1 py-1.5"
                  style={{
                    background: `${BAND_COLOR[b.band]}${b.band === band ? "40" : "1a"}`,
                    color: BAND_COLOR[b.band],
                    outline: b.band === band ? `2px solid ${BAND_COLOR[b.band]}` : undefined,
                  }}
                >
                  <span className="block text-sm font-black">{b.from}–{b.to}</span>
                  {tg(`rubric.${b.band}`)}
                </li>
              ))}
            </ol>
          </div>
          {custom ? <p className="mt-2 rounded-xl bg-brand/15 p-2 text-xs font-semibold">{tg("customByCoach", { name: custom.coach_name })}</p> : null}
          {custom?.objective || guide?.objective ? (
            <details className="group mt-4 rounded-xl border border-brand/40 bg-brand/10 text-sm" data-testid="stroke-objective">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3 text-xs font-bold uppercase tracking-wider text-petrol">
                {tg("objective")}
                <span className="text-lg transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <p className="px-3 pb-3">{custom?.objective || guide?.objective}</p>
            </details>
          ) : null}
          {ev && ev.overall !== null && Number(ev.overall) <= 6 && ev.issues.length ? (
            <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="improve-brief">
              <p className="font-bold">{t("improveBrief")}</p>
              {/* De mayor a menor importancia, cada punto en su guion */}
              <ul className="mt-1 space-y-0.5">
                {[...ev.issues]
                  .sort((a, b) => b.priority - a.priority)
                  .slice(0, 3)
                  .map((x, i, all) => (
                    <li key={x.indicator}>
                      - {x.label.charAt(0).toLowerCase() + x.label.slice(1)}
                      {i === all.length - 1 ? "." : ""}
                    </li>
                  ))}
              </ul>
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
              <p className="text-xs font-bold uppercase tracking-wider text-muted">{takeNotes.length > 1 ? t("overallCombined", { n: takeNotes.length }) : t("overall")}</p>
              <p className="text-5xl font-black text-petrol">
                {ev.overall !== null ? nf.format(Number(ev.overall)) : "—"}
                <span className="text-lg text-muted"> /10</span>
              </p>
            </div>
            {evReliability ? (
              <div className="text-right" data-testid="vision-reliability">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("reliability")}</p>
                <p className={`text-2xl font-black ${evReliability.pct >= 60 ? "text-petrol" : evReliability.pct >= 30 ? "text-amber-600" : "text-red-600"}`}>{evReliability.pct}%</p>
                <p className="text-xs text-muted">{t("reliabilityParams", { n: evReliability.evaluated, total: evReliability.total })}</p>
              </div>
            ) : null}
          </div>
          {evReliability && evReliability.pct < 30 ? <p className="mt-2 rounded-xl bg-amber-50 p-2 text-xs text-amber-900">{t("reliabilityLow")}</p> : null}
          {takeNotes.length > 1 ? (
            <div className="mt-4" data-testid="vision-take-notes">
              <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("byTake")}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {takeNotes.map((n) => (
                  <div key={n.view} className="rounded-xl bg-mist p-3">
                    <p className="text-sm font-semibold">{tv(n.view as "side")}</p>
                    <p className="text-2xl font-black">{n.overall !== null ? nf.format(Number(n.overall)) : "—"}<span className="text-sm text-muted"> /10</span></p>
                    <p className="text-xs text-muted">{t("reliabilityShort", { pct: n.pct, n: n.evaluated, total: n.total })}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{t("byTakeNote")}</p>
            </div>
          ) : null}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {ev.areas.filter((a) => !RETIRED_AREAS.includes(a.code) && a.score !== null).map((a) => {
              // Si GNOHUB ha revisado el apartado viendo el vídeo, solo se enseña esa revisión
              const inds = a.ai ? [] : (ev.indicators ?? []).filter((i) => i.area === a.code && i.score !== null);
              return (
                <div key={a.code} id={`area-${a.code}`} className="rounded-xl bg-mist p-3">
                  <p className="text-sm font-semibold">{a.name.replace(/ por la IA$/, " en el vídeo")}</p>
                  <p className="text-2xl font-black">{a.score !== null ? nf.format(Number(a.score)) : <span className="text-base text-muted">{t("notEvaluable")}</span>}</p>
                  {a.ai ? null : <p className="text-xs text-muted">{t("indicatorsCount", { n: a.evaluated, total: a.total })}</p>}
                  {a.ai ? (
                    <p className="mt-1 rounded-lg bg-brand/15 p-2 text-xs" data-testid={`area-ai-${a.code}`}>
                      <b className="text-petrol">{a.code.startsWith("bio_") ? `${nf.format(a.ai.score)}/10 ·` : t("areaAi", { score: nf.format(a.ai.score) })}</b>
                      {a.ai.note ? ` ${a.ai.note}` : ""}
                    </p>
                  ) : null}
                  {inds.length ? (
                    <ul className="mt-2 space-y-1 text-xs">
                      {inds.map((i) => (
                        <li key={i.code} id={`ind-${i.code}`} className="flex justify-between gap-2 scroll-mt-24 target:font-bold target:text-brand-dark">
                          <span>{i.name}</span>
                          <span className="font-semibold">{nf.format(Number(i.score))}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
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
                <ol className="mt-1 space-y-2 text-sm" data-testid="issues-list">
                  {ev.issues.map((s, i) => {
                    const a = improvementArticle(articles, { metric: metricOf.get(s.indicator) }, category);
                    return (
                      <li key={s.indicator}>
                        <span className="font-semibold">{i + 1}. {s.label}</span>
                        {a ? (
                          <details className="mt-1 rounded-xl border border-brand/30 bg-brand/10 p-2 text-xs">
                            <summary className="cursor-pointer font-bold text-petrol">{t("methodologyTip")}: {a.title}</summary>
                            <p className="mt-1 whitespace-pre-line text-ink/90">{a.body}</p>
                          </details>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="text-sm text-muted">{t("none")}</p>
              )}
            </div>
          </div>
        </Card>
      ) : null}

      {bio ? <BiomechCard result={bio.result} measurement={bio.measurement} /> : null}

      {gnoReview ? <GnoReport review={gnoReview} optimalView={gnoProfile?.optimal_view ?? null} profileTitle={gnoProfile?.title ?? null} /> : null}

      {aiOn && ev ? <AiStrokeComplement analysisId={id} initial={aiText("complement")} /> : null}

      <div className="mt-4" data-testid="global-toggle-wrap">
        <GlobalToggle videoId={video.id} inGlobal={video.in_global} />
      </div>

      <Card className="mt-4">
        <h2 className="font-bold">{t("evidence")}</h2>
        <div className="mt-2 space-y-2 text-sm" data-testid="vision-metrics">
          {MOMENT_ORDER.map((moment) => {
            // Agrupado por momento del golpe; cada grupo se abre para ver sus datos
            const group = metrics.filter((m) => m.kind !== "not_evaluable" && m.value !== null && metricMoment(m.code) === moment);
            if (!group.length) return null;
            return (
              <details key={moment} className="group/m rounded-xl bg-mist/60" data-testid={`moment-${moment}`}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3 text-xs font-black uppercase tracking-wider text-petrol">
                  <span>{t(`moments.${moment}`)} · {group.length}</span>
                  <span className="text-lg transition group-open/m:rotate-45" aria-hidden="true">+</span>
                </summary>
                <ul className="divide-y divide-ink/10 px-3 pb-2">
                  {group.map((m) => (
                    <li key={m.code}>
                      <details className="group">
                        <summary className="flex cursor-pointer list-none items-start gap-2 py-2">
                          <span
                            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-petrol text-sm font-black text-brand-ink group-open:bg-brand group-open:text-brand-ink"
                            aria-hidden="true"
                          >
                            <span className="group-open:hidden">+</span>
                            <span className="hidden group-open:inline">−</span>
                          </span>
                          <span className="min-w-0 flex-1">
                            {tm(`${m.code}.name` as "knee_flexion_p90.name")}
                            {m.note ? <span className="block text-xs text-muted">{m.note.replace(/^Revisi[oó]n (visual de la IA|del vídeo por la IA)/, "Revisado por GNOHUB")}</span> : null}
                          </span>
                          <span className="text-right">
                            <span className="block font-bold">{m.value === null ? "—" : `${nf.format(Number(m.value))} ${m.unit}`}</span>
                            {(() => {
                              // Rango correcto e ideal, y si el valor está dentro
                              const tg = m.value === null ? null : targetOf(m.code, Number(m.value), m.unit);
                              return (
                                <>
                                  {tg ? (
                                    <span className="block text-[11px] text-muted" data-testid={`target-${m.code}`}>
                                      {t("targetCorrect", { range: tg.correct })}
                                      {tg.ideal ? ` · ${t("targetIdeal", { range: tg.ideal })}` : ""}
                                    </span>
                                  ) : null}
                                  <span className="mt-0.5 flex flex-wrap justify-end gap-1">
                                    <Badge tone={kindTone(m.kind)}>{tk(m.kind)}</Badge>
                                  </span>
                                </>
                              );
                            })()}
                          </span>
                        </summary>
                        <div className="mb-3 ml-8 space-y-2 rounded-xl bg-mist p-3 text-sm">
                          <p>{tm(`${m.code}.explain` as "knee_flexion_p90.explain")}</p>
                          <p className="text-muted">{tk(`${m.kind}Explain` as "measuredExplain")}</p>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      </Card>

      {/* Análisis con IA */}
      <div className="mt-6" data-testid="ai-section">
      {aiOn && ev ? (
        // Con o sin la biomecánica en la nota son dos resúmenes distintos (key: se reinicia al cambiar)
        <AiStrokeSummary
          key={withPosition && canAddPosition ? "pos" : "base"}
          analysisId={id}
          withPosition={withPosition && canAddPosition}
          initial={aiText(withPosition && canAddPosition ? "summary_position" : "summary")}
        />
      ) : null}


      </div>

      {guide ? (
        <details className="group mt-6 rounded-3xl border border-brand/25 bg-surface" data-testid="stroke-howto">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5 text-lg font-black text-petrol">
            {tg("howTo")}
            <span className="text-2xl transition group-open:rotate-45" aria-hidden="true">+</span>
          </summary>
          <div className="px-5 pb-5">
            <StrokeGuidePanel
              steps={guide.steps}
              checks={checks}
              skeleton={skeleton}
              draft={guide.status === "draft"}
              positionEnabled={pos.enabled}
              objective={null}
              movement={movement}
            />
          </div>
        </details>
      ) : null}

      {videoUrl ? (
        <Card className="mt-4">
          <h2 className="font-bold">{t("video")}</h2>
          <video src={videoUrl} controls playsInline className="mt-2 w-full rounded-xl bg-black" />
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

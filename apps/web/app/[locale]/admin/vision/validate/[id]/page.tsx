import {
  angleSeries,
  decompressPose,
  evaluateBiomech,
  parseGnoReview,
  parsePerspective,
  PERSPECTIVES,
  POINTS_KEYS,
  POINTS_MAX,
  POINTS_NAMES,
  sortGnoErrors,
  type StoredOpenAiReview,
  type BiomechConfig,
  type BiomechResult,
  type Measurement,
  type Perspective,
} from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { DiagnosisReviewForm, VerifyStrokeForm } from "@/components/vision/diagnosis-review-form";
import { OpenAiDebug } from "@/components/vision/openai-debug";
import { ValidationViewer } from "@/components/vision/validation-viewer";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

/**
 * Validación de un análisis: esqueleto sobre el vídeo, ángulos, evolución temporal, fases, rangos
 * usados, confianza, reglas activadas con su motivo exacto y, para cada diagnóstico, confirmar,
 * rechazar o modificar (datos de validación; no cambian las referencias generales).
 */
export default async function ValidatePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ stroke?: string; persp?: string }>;
}) {
  const { locale, id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireAdmin(locale, `/admin/vision/validate/${id}`);
  const t = await getTranslations("Vision.validate");
  const tb = await getTranslations("Vision.biomech");
  const { data: analysis } = await supabase
    .from("vision_analyses")
    .select("id, user_id, pose, keyframes_path, vision_videos(id, stroke, storage_path, width, height, laterality, perspective_deg, camera_side, stroke_check, stroke_source)")
    .eq("id", id)
    .maybeSingle();
  if (!analysis) notFound();
  const video = analysis.vision_videos as unknown as {
    id: string;
    stroke: string | null;
    storage_path: string | null;
    width: number | null;
    height: number | null;
    laterality: string | null;
    perspective_deg: number | null;
    camera_side: string | null;
    stroke_check: { status?: string; evidence?: string[] } | null;
    stroke_source: string | null;
  } | null;
  const [{ data: bioRow }, { data: visual }, { data: reviews }, signed, { data: cfgRow }, { data: sample }, { data: profs }] = await Promise.all([
    supabase.from("vision_biomech_results").select("measurement, result, config_id").eq("analysis_id", id).maybeSingle(),
    supabase.from("ai_analysis_reviews").select("content").eq("analysis_id", id).eq("kind", "visual").maybeSingle(),
    supabase.from("vision_diagnosis_reviews").select("item_key, verdict, modified_text, comment, reviewer_id").eq("analysis_id", id),
    video?.storage_path ? supabase.storage.from("vision-videos").createSignedUrl(video.storage_path, 3600) : Promise.resolve({ data: null }),
    supabase.from("vision_biomech_configs").select("config, version").eq("status", "active").maybeSingle(),
    video ? supabase.from("vision_training_samples").select("user_stroke, verified_stroke, verified_at, verification_note").eq("video_id", video.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("vision_stroke_profiles").select("perspective, strokes"),
  ]);
  const m = (bioRow?.measurement ?? null) as Measurement | null;
  const r = (bioRow?.result ?? null) as BiomechResult | null;
  let gno = null;
  let oa: StoredOpenAiReview | null = null;
  try {
    const j = visual?.content ? (JSON.parse(visual.content) as { gno?: unknown; source?: string }) : null;
    gno = j?.gno ? parseGnoReview(JSON.stringify(j.gno)) : null;
    oa = j?.source === "openai" ? (j as unknown as StoredOpenAiReview) : null;
  } catch {
    gno = null;
  }
  // Banco de pruebas: el MISMO esqueleto medido, evaluado con otro golpe u otra perspectiva
  const cfgAll = (cfgRow?.config ?? null) as BiomechConfig | null;
  const benchStroke = sp.stroke && cfgAll?.strokes[sp.stroke] ? sp.stroke : (video?.stroke ?? "");
  const benchPersp = (PERSPECTIVES as readonly number[]).includes(Number(sp.persp)) ? (Number(sp.persp) as Perspective) : ((video?.perspective_deg as Perspective | null) ?? 90);
  const optimalOf = (st: string) => {
    const pr = ((profs ?? []) as { perspective: string; strokes: string[] }[]).find((x) => x.strokes.includes(st));
    return pr ? parsePerspective(pr.perspective).deg : null;
  };
  const interp = r ? { impact: r.components.impact ? r.components.impact.value / 10 : null, prep: r.components.prep ? r.components.prep.value / 10 : null, finish: r.components.finish ? r.components.finish.value / 10 : null } : {};
  const runBench = (st: string, p: Perspective) => (m && cfgAll ? evaluateBiomech(m, st, cfgAll, { interpretation: interp, perspectiveDeg: p, optimalDeg: optimalOf(st) }) : null);
  const a0 = video?.stroke ? runBench(video.stroke, (video.perspective_deg as Perspective | null) ?? 90) : null;
  const b0 = benchStroke ? runBench(benchStroke, benchPersp) : null;
  const fmtVars = (x: BiomechResult | null) => (x ? x.variables.filter((v) => v.preferred).map((v) => `${v.code} ${v.preferred![0]}–${v.preferred![1]} → ${v.zone}`).join("; ") : "—");
  const benchRows = [
    { label: t("benchFamily"), a: a0?.family ?? "—", b: b0?.family ?? "—" },
    { label: t("benchWeights"), a: a0 && cfgAll ? JSON.stringify(cfgAll.weights[cfgAll.strokes[a0.stroke]!.weightsGroup]) : "—", b: b0 && cfgAll ? JSON.stringify(cfgAll.weights[cfgAll.strokes[b0.stroke]!.weightsGroup]) : "—" },
    { label: t("benchVars"), a: fmtVars(a0), b: fmtVars(b0) },
    { label: t("benchEvaluable"), a: a0 ? a0.variables.filter((v) => v.zone !== "not_evaluable").map((v) => v.code).join(", ") : "—", b: b0 ? b0.variables.filter((v) => v.zone !== "not_evaluable").map((v) => v.code).join(", ") : "—" },
    { label: t("benchRules"), a: a0 ? a0.rules.map((x) => `${x.code}:${x.status}`).join(", ") || "—" : "—", b: b0 ? b0.rules.map((x) => `${x.code}:${x.status}`).join(", ") || "—" : "—" },
    { label: t("benchScore"), a: a0?.score === null || !a0 ? "—" : String(a0.score), b: b0?.score === null || !b0 ? "—" : String(b0.score) },
    { label: t("benchConfidence"), a: a0 ? `${Math.round(a0.confidence * 100)} %` : "—", b: b0 ? `${Math.round(b0.confidence * 100)} %` : "—" },
    { label: t("benchClass"), a: a0?.classification ?? "—", b: b0?.classification ?? "—" },
  ];
  const w = video?.width ?? 1280;
  const h = video?.height ?? 720;
  const frames = decompressPose(analysis.pose as { t: number; p: number[] | null }[] | null);
  const series = frames.length ? angleSeries(frames, w, h, m?.arm ?? "right") : [];
  const markers = m
    ? (["load", "backswing", "acceleration", "impact", "finish"] as const).filter((k) => m.phases[k] !== null).map((k) => ({ key: k, t: m.phases[k] as number }))
    : [];
  const bands = (r?.variables ?? [])
    .filter((v) => v.preferred && (v.code === "knee_flex_load" || v.code.startsWith("elbow")))
    .map((v) => ({ label: v.code, preferred: v.preferred!, color: v.code === "knee_flex_load" ? "#0E9E92" : "#7C3AED" }));
  const mine = new Map(((reviews ?? []) as { item_key: string; verdict: string; modified_text: string | null; comment: string | null; reviewer_id: string }[]).filter((x) => x.reviewer_id === user.id).map((x) => [x.item_key, x]));
  const others = ((reviews ?? []) as { item_key: string; verdict: string }[]).length;
  const items: { key: string; label: string; detail: string[] }[] = [
    // Puntos de OpenAI por apartado: corregirlos aquí alimenta la memoria de los próximos análisis
    ...(oa
      ? POINTS_KEYS.map((k) => ({
          key: `pts:${k}`,
          label: `${POINTS_NAMES[k]}: ${oa!.total.byKey[k] === null ? "—" : `${oa!.total.byKey[k]}/${POINTS_MAX[k]}`}`,
          detail: [oa!.points[k]?.justification ?? ""].filter(Boolean),
        }))
      : []),
    ...(r?.rules ?? []).map((x) => ({
      key: `rule:${x.code}`,
      label: `${x.label} — ${tb(`ruleStatus.${x.status}`)}`,
      detail: [...x.evidence.map((e) => `${e.text}${e.t !== null ? ` (${e.t.toFixed(2)} s)` : ""}`), `${tb("correction")} ${x.correction}`],
    })),
    ...(gno ? sortGnoErrors(gno.errors) : []).map((e, i) => ({
      key: `gno:${i + 1}`,
      label: `${e.observed} — ${t("interpretation")}`,
      detail: [e.causes.length ? `${t("causes")} ${e.causes.join("; ")}` : "", e.hypothesis ? `${t("hypothesis")} ${e.hypothesis}` : "", `${t("confidence")} ${Math.round(e.confidence * 100)} %`, e.at !== null ? `${t("frame")} ${e.at} s` : ""].filter(Boolean),
    })),
    ...(r ? [{ key: "classification", label: `${t("classificationItem")}: ${tb(`classification.${r.classification}`)}`, detail: [] }] : []),
  ];

  return (
    <div className="space-y-4">
      <Link href="/admin/vision/validate" className="text-sm font-semibold text-muted hover:text-ink">
        ← {t("title")}
      </Link>
      <h2 className="text-xl font-bold">{(video?.stroke ?? "—").replace(/_/g, " ")}</h2>
      <ValidationViewer src={signed.data?.signedUrl ?? null} frames={frames} series={series} markers={markers} bands={bands} aspect={w / h} />
      <OpenAiDebug supabase={supabase} analysisId={id} keyframesPath={(analysis.keyframes_path as string | null) ?? null} review={oa} />

      {r && m ? (
        <Card>
          <h3 className="font-bold">{t("engineTitle")}</h3>
          <ul className="mt-2 space-y-1 text-sm" data-testid="validate-engine">
            <li>
              {t("config", { version: r.configVersion, status: r.configStatus })} · {t("engine", { engine: r.engine })}
            </li>
            <li>
              {t("scoreLine", { score: r.score === null ? "—" : (r.score / 10).toFixed(2) })} · {t("confidenceLine", { pct: Math.round(r.confidence * 100) })} ({Object.entries(r.confidenceFactors).map(([k, v]) => `${k} ${Math.round(v * 100)} %`).join(", ")})
            </li>
            <li>{t("components", { list: Object.entries(r.components).map(([k, c]) => `${k} ${c!.value} (${c!.source})`).join(" · ") || "—" })}</li>
            <li>
              {t("fps", { fps: m.fps })} · {t("visibility", { pct: Math.round(m.visibility * 100) })} · {t("arm", { arm: m.arm })} · {t("family", { family: r.family ?? "—" })}
            </li>
            <li className="text-xs text-muted">{Object.entries(m.phases.method).map(([k, v]) => `${k}: ${v}`).join(" · ")}</li>
          </ul>
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {r.variables.map((v) => (
              <li key={v.code} className="py-1.5">
                <b>{v.code}</b>: {v.value === null ? "—" : `${v.value}${v.unit}`} [{v.kind}] → {v.zone}
                {v.preferred ? ` · ${t("rangeUsed", { p: `${v.preferred[0]}–${v.preferred[1]}`, tol: v.tolerance ? `${v.tolerance[0]}–${v.tolerance[1]}` : "—", m: v.margin })}` : ""}
                {v.t !== null ? ` · ${v.t.toFixed(2)} s (#${v.frame})` : ""}
                <span className="block text-xs text-muted">{v.note}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            {t("signals")}:{" "}
            {Object.entries(r.signals)
              .filter(([, s]) => s?.on)
              .map(([k, s]) => `${k} (${s!.text})`)
              .join(" · ") || "—"}
          </p>
          <p className="text-xs text-muted">{t("normalized", { json: JSON.stringify(m.normalized) })}</p>
        </Card>
      ) : (
        <Card>
          <p className="text-sm text-muted">{t("noEngine")}</p>
        </Card>
      )}

      {m && cfgRow ? (
        <Card>
          <h3 className="font-bold">{t("benchTitle")}</h3>
          <p className="text-xs text-muted">{t("benchHint")}</p>
          <form method="get" className="mt-2 flex flex-wrap items-end gap-2 text-sm" data-testid="bench-form">
            <label className="flex flex-col">
              {t("benchStroke")}
              <select name="stroke" defaultValue={benchStroke} className="rounded-lg border border-ink/15 p-1.5">
                {Object.keys((cfgRow.config as BiomechConfig).strokes).map((st) => (
                  <option key={st} value={st}>
                    {st.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col">
              {t("benchPersp")}
              <select name="persp" defaultValue={String(benchPersp)} className="rounded-lg border border-ink/15 p-1.5">
                {PERSPECTIVES.map((p) => (
                  <option key={p} value={p}>
                    {p}°
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="rounded-full bg-petrol px-4 py-1.5 font-bold text-brand-ink">
              {t("benchRun")}
            </button>
          </form>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-xs" data-testid="bench-table">
              <thead>
                <tr className="text-left">
                  <th className="p-1">{t("benchCol")}</th>
                  <th className="p-1">{t("benchSaved", { stroke: (video?.stroke ?? "—").replace(/_/g, " "), p: video?.perspective_deg ?? "—" })}</th>
                  <th className="p-1">{t("benchNew", { stroke: benchStroke.replace(/_/g, " "), p: benchPersp })}</th>
                </tr>
              </thead>
              <tbody>
                {benchRows.map((row) => (
                  <tr key={row.label} className={`border-t border-ink/10 ${row.a !== row.b ? "bg-amber-50" : ""}`}>
                    <td className="p-1 font-semibold">{row.label}</td>
                    <td className="p-1">{row.a}</td>
                    <td className="p-1">{row.b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {video ? (
        <Card>
          <h3 className="font-bold">{t("labelTitle")}</h3>
          <ul className="mt-1 text-sm">
            <li>{t("labelUser", { stroke: (sample?.user_stroke ?? video.stroke ?? "—").replace(/_/g, " "), source: video.stroke_source ?? "—" })}</li>
            <li>{t("labelSetup", { lat: video.laterality ?? "—", p: video.perspective_deg ?? "—", side: video.camera_side ?? "—" })}</li>
            <li>{t("labelCheck", { status: video.stroke_check?.status ?? "—", ev: (video.stroke_check?.evidence ?? []).join(", ") || "—" })}</li>
            <li data-testid="label-verified">{sample?.verified_stroke ? t("labelVerified", { stroke: sample.verified_stroke.replace(/_/g, " ") }) : t("labelNotVerified")}</li>
          </ul>
          {sample ? <VerifyStrokeForm videoId={video.id} strokes={Object.keys((cfgRow?.config as BiomechConfig | undefined)?.strokes ?? {})} current={sample.verified_stroke ?? sample.user_stroke} /> : <p className="mt-1 text-xs text-muted">{t("labelNoSample")}</p>}
        </Card>
      ) : null}

      <Card>
        <h3 className="font-bold">{t("diagnosesTitle")}</h3>
        <p className="text-xs text-muted">{t("diagnosesHint", { n: others })}</p>
        <ul className="mt-2 space-y-3 text-sm">
          {items.map((it) => {
            const cur = mine.get(it.key);
            return (
              <li key={it.key} className="rounded-xl bg-mist/60 p-2">
                <b>{it.label}</b>
                {it.detail.map((d, i) => (
                  <p key={i} className="text-xs text-muted">
                    {d}
                  </p>
                ))}
                <DiagnosisReviewForm analysisId={id} playerId={analysis.user_id as string} itemKey={it.key} itemLabel={it.label} current={cur ? { verdict: cur.verdict, modified: cur.modified_text, comment: cur.comment } : null} />
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

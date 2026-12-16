import { angleSeries, decompressPose, parseGnoReview, sortGnoErrors, type BiomechResult, type Measurement } from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { DiagnosisReviewForm } from "@/components/vision/diagnosis-review-form";
import { ValidationViewer } from "@/components/vision/validation-viewer";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

/**
 * Validación de un análisis: esqueleto sobre el vídeo, ángulos, evolución temporal, fases, rangos
 * usados, confianza, reglas activadas con su motivo exacto y, para cada diagnóstico, confirmar,
 * rechazar o modificar (datos de validación; no cambian las referencias generales).
 */
export default async function ValidatePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireAdmin(locale, `/admin/vision/validate/${id}`);
  const t = await getTranslations("Vision.validate");
  const tb = await getTranslations("Vision.biomech");
  const { data: analysis } = await supabase
    .from("vision_analyses")
    .select("id, user_id, pose, vision_videos(stroke, storage_path, width, height)")
    .eq("id", id)
    .maybeSingle();
  if (!analysis) notFound();
  const video = analysis.vision_videos as unknown as { stroke: string | null; storage_path: string | null; width: number | null; height: number | null } | null;
  const [{ data: bioRow }, { data: visual }, { data: reviews }, signed] = await Promise.all([
    supabase.from("vision_biomech_results").select("measurement, result, config_id").eq("analysis_id", id).maybeSingle(),
    supabase.from("ai_analysis_reviews").select("content").eq("analysis_id", id).eq("kind", "visual").maybeSingle(),
    supabase.from("vision_diagnosis_reviews").select("item_key, verdict, modified_text, comment, reviewer_id").eq("analysis_id", id),
    video?.storage_path ? supabase.storage.from("vision-videos").createSignedUrl(video.storage_path, 3600) : Promise.resolve({ data: null }),
  ]);
  const m = (bioRow?.measurement ?? null) as Measurement | null;
  const r = (bioRow?.result ?? null) as BiomechResult | null;
  let gno = null;
  try {
    const j = visual?.content ? (JSON.parse(visual.content) as { gno?: unknown }) : null;
    gno = j?.gno ? parseGnoReview(JSON.stringify(j.gno)) : null;
  } catch {
    gno = null;
  }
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

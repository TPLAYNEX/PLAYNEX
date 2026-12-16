import type { BiomechResult, Measurement } from "@playnex/core";
import { useTranslations } from "next-intl";

/**
 * Resultado del motor biomecánico GNOHUB: compatibilidad y confianza (separadas), clasificación,
 * variables con su tipo (medido / estimado / no evaluable), rango PROVISIONAL, margen y zona, la
 * coordinación medida y las reglas activadas con sus evidencias, instantes y corrección.
 */
export function BiomechCard({ result, measurement }: { result: BiomechResult; measurement: Measurement }) {
  const t = useTranslations("Vision.biomech");
  const nf = (n: number, d = 1) => n.toLocaleString("es", { maximumFractionDigits: d });
  const range = (r: [number, number] | null, unit: string) => (r ? `${nf(r[0], 2)}–${nf(r[1], 2)}${unit}` : "—");
  const tone = { preferred: "bg-emerald-100 text-emerald-900", tolerance: "bg-amber-100 text-amber-900", review: "bg-orange-100 text-orange-900", not_evaluable: "bg-ink/10 text-muted" } as const;
  const vars = result.variables.filter((v) => v.preferred || v.kind !== "not_evaluable");
  const at = (s: number | null) => (s === null ? "" : t("atImpact", { s: nf(s - measurement.phases.impact, 2) }));
  return (
    <section className="mt-6 space-y-3 rounded-2xl border border-brand/30 bg-surface p-4 shadow-sm" data-testid="biomech-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-black text-petrol">{t("title")}</h2>
          <p className="text-xs text-muted">{t(`classification.${result.classification}`)}</p>
        </div>
        <div className="flex gap-3 text-center">
          <div data-testid="biomech-score">
            <p className="text-2xl font-black">{result.score === null ? "—" : nf(result.score / 10)}</p>
            <p className="text-[11px] text-muted">{t("score")}</p>
          </div>
          <div data-testid="biomech-confidence">
            <p className="text-2xl font-black">{Math.round(result.confidence * 100)} %</p>
            <p className="text-[11px] text-muted">{t("confidence")}</p>
          </div>
        </div>
      </div>
      {result.missingEssential.length ? <p className="rounded-xl bg-amber-50 p-2 text-sm text-amber-900">{t("missing", { list: result.missingEssential.map((c) => t(`vars.${c}` as "vars.knee_flex_load")).join(", ") })}</p> : null}

      {result.rules.length ? (
        <div>
          <h3 className="text-sm font-bold">{t("rulesTitle")}</h3>
          <ul className="mt-1 space-y-2 text-sm">
            {result.rules.map((r) => (
              <li key={r.code} className="rounded-xl bg-mist/60 p-2" data-testid={`biomech-rule-${r.code}`}>
                <b>{r.label}</b> · <span className="text-xs">{t(`ruleStatus.${r.status}`)}</span>
                <ul className="mt-1 text-xs text-muted">
                  {r.evidence.map((e) => (
                    <li key={e.signal}>
                      - {e.text}
                      {e.t !== null ? ` · ${at(e.t)}` : ""}
                    </li>
                  ))}
                </ul>
                {r.status === "confirmed" ? (
                  <p className="mt-1 text-xs">
                    <b>{t("correction")}</b> {r.correction}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted">{t("noRules")}</p>
      )}

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold text-petrol">
          {t("variablesTitle")}
          <span className="text-lg transition group-open:rotate-45" aria-hidden="true">+</span>
        </summary>
        <ul className="mt-2 divide-y divide-ink/10 text-sm" data-testid="biomech-variables">
          {vars.map((v) => (
            <li key={v.code} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b>{t(`vars.${v.code}` as "vars.knee_flex_load")}</b>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tone[v.zone]}`}>{t(`zones.${v.zone}`)}</span>
              </div>
              <p className="text-xs">
                {v.value === null ? t("noValue") : `${nf(v.value, 2)}${v.unit}`} · {t(`kinds.${v.kind}`)}
                {v.t !== null ? ` · ${at(v.t)}` : ""}
              </p>
              {v.preferred ? (
                <p className="text-[11px] text-muted">
                  {t("preferred", { r: range(v.preferred, v.unit) })} · {t("tolerance", { r: v.tolerance ? range(v.tolerance, v.unit) : t("pending") })} · ± {nf(v.margin)}
                  {v.unit}
                </p>
              ) : null}
              <p className="text-[11px] text-muted">{v.note}</p>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">
          {t("coordination", { score: measurement.coordination.orderScore === null ? "—" : `${measurement.coordination.orderScore} %` })}
          {Object.entries(measurement.coordination.peaks).length
            ? ` · ${Object.entries(measurement.coordination.peaks)
                .map(([k, p]) => `${t(`segments.${k}` as "segments.pelvis")} ${p} %`)
                .join(" · ")}`
            : ""}
        </p>
      </details>
      <p className="text-[11px] text-muted">{t("disclaimer", { version: result.configVersion })}</p>
    </section>
  );
}

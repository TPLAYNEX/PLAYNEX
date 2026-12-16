import { GNO_PHASES, GNO_SEGMENTS, sortGnoErrors, type GnoReview, type GnoStatus } from "@playnex/core";
import { useTranslations } from "next-intl";

/**
 * Informe GNOHUB (manual biomecánico + guía de grabación): captura y perspectiva, fases del gesto,
 * segmentos corporales, coordinación y errores prioritarios separando lo OBSERVADO, las posibles
 * CAUSAS y las HIPÓTESIS, cada uno con su confianza, con corrección y ejercicio.
 */
const tone: Record<GnoStatus, string> = {
  ok: "bg-emerald-100 text-emerald-900",
  improve: "bg-amber-100 text-amber-900",
  error: "bg-red-100 text-red-900",
  not_evaluable: "bg-ink/10 text-muted",
};

export function GnoReport({ review, optimalView, profileTitle }: { review: GnoReview; optimalView: string | null; profileTitle: string | null }) {
  const t = useTranslations("Vision.gno");
  const pct = (c: number) => `${Math.round(c * 100)} %`;
  const errors = sortGnoErrors(review.errors);
  const cap = review.capture;
  return (
    <section className="mt-6 space-y-3" data-testid="gno-report">
      {/* Errores prioritarios: lo primero que hay que leer */}
      {errors.length ? (
        <div className="rounded-2xl border border-red-200 bg-surface p-4 shadow-sm">
          <h2 className="font-black text-petrol">{t("errorsTitle")}</h2>
          <ol className="mt-2 space-y-3 text-sm">
            {errors.map((e, i) => (
              <li key={i} className="rounded-xl bg-mist/60 p-3" data-testid="gno-error">
                <p className="font-bold">
                  {i + 1}. {e.observed}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {e.phase ? `${t(`phases.${e.phase}`)} · ` : ""}
                  {e.at !== null ? `${t("at", { s: e.at.toFixed(2).replace(".", ",") })} · ` : ""}
                  {t(`influence.${e.influence}`)} · {t("confidence", { pct: pct(e.confidence) })}
                </p>
                {e.causes.length ? (
                  <p className="mt-1">
                    <b>{t("causes")}</b> {e.causes.join("; ")}
                  </p>
                ) : null}
                {e.hypothesis ? (
                  <p className="mt-1">
                    <b>{t("hypothesis")}</b> {e.hypothesis}
                  </p>
                ) : null}
                {e.correction ? (
                  <p className="mt-1">
                    <b>{t("correction")}</b> {e.correction}
                  </p>
                ) : null}
                {e.exercise ? (
                  <p className="mt-1">
                    <b>{t("exercise")}</b> {e.exercise}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {review.strengths.length ? (
        <div className="rounded-2xl border border-emerald-200 bg-surface p-4 text-sm shadow-sm">
          <h2 className="font-black text-petrol">{t("strengthsTitle")}</h2>
          <ul className="mt-1 space-y-0.5">
            {review.strengths.map((s, i) => (
              <li key={i}>
                - {s.note} <span className="text-xs text-muted">({t("confidence", { pct: pct(s.confidence) })})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Fases del gesto */}
      <details className="group rounded-2xl border border-brand/25 bg-surface p-4" data-testid="gno-phases">
        <summary className="flex cursor-pointer list-none items-center justify-between font-black text-petrol">
          {t("phasesTitle")}
          <span className="text-xl transition group-open:rotate-45" aria-hidden="true">+</span>
        </summary>
        <ul className="mt-2 space-y-2 text-sm">
          {GNO_PHASES.map((p) => {
            const v = review.phases[p];
            return (
              <li key={p}>
                <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-bold ${tone[v?.status ?? "not_evaluable"]}`}>{t(`status.${v?.status ?? "not_evaluable"}`)}</span>
                <b>{t(`phases.${p}`)}</b>
                {v?.note ? `: ${v.note}` : ""}
                {v && v.status !== "not_evaluable" ? <span className="text-xs text-muted"> ({t("confidence", { pct: pct(v.confidence) })})</span> : null}
              </li>
            );
          })}
        </ul>
        {review.coordination?.note ? (
          <p className="mt-3 text-sm">
            <b>{t("coordination")}</b> {review.coordination.note} <span className="text-xs text-muted">({t("confidence", { pct: pct(review.coordination.confidence) })})</span>
          </p>
        ) : null}
      </details>

      {/* Segmentos corporales */}
      <details className="group rounded-2xl border border-brand/25 bg-surface p-4" data-testid="gno-segments">
        <summary className="flex cursor-pointer list-none items-center justify-between font-black text-petrol">
          {t("segmentsTitle")}
          <span className="text-xl transition group-open:rotate-45" aria-hidden="true">+</span>
        </summary>
        <ul className="mt-2 space-y-2 text-sm">
          {GNO_SEGMENTS.map((sg) => {
            const v = review.segments[sg];
            return (
              <li key={sg}>
                <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-bold ${tone[v?.status ?? "not_evaluable"]}`}>{t(`status.${v?.status ?? "not_evaluable"}`)}</span>
                <b>{t(`segments.${sg}`)}</b>
                {v?.note ? `: ${v.note}` : ""}
              </li>
            );
          })}
        </ul>
        {review.notEvaluable.length ? (
          <p className="mt-3 text-xs text-muted">
            <b>{t("notEvaluable")}</b> {review.notEvaluable.join("; ")}
          </p>
        ) : null}
      </details>

      {/* Captura: variante, lateralidad, perspectiva y calidad */}
      <details className="group rounded-2xl border border-brand/25 bg-surface p-4" data-testid="gno-capture">
        <summary className="flex cursor-pointer list-none items-center justify-between font-black text-petrol">
          {t("captureTitle")}
          <span className="text-xl transition group-open:rotate-45" aria-hidden="true">+</span>
        </summary>
        <ul className="mt-2 space-y-1 text-sm">
          {profileTitle ? <li>{t("variant", { name: profileTitle })}</li> : null}
          {review.laterality ? <li>{t(`laterality.${review.laterality}`)}</li> : null}
          <li>
            {t("view", { view: cap.view ? t(`views.${cap.view}` as "views.side") : "—" })}
            {optimalView ? ` · ${t("optimal", { view: t(`views.${optimalView}` as "views.side") })}` : ""}
            {cap.optimal === false ? ` · ${t("notOptimal")}` : ""}
          </li>
          <li>{t(`quality.${cap.quality}`)}</li>
          {cap.issues.map((x, i) => (
            <li key={i} className="text-xs text-muted">
              - {x}
            </li>
          ))}
          <li className="text-xs text-muted">{t("impactEstimated")}</li>
          {!review.ballVisible ? <li className="text-xs text-muted">{t("noBall")}</li> : null}
        </ul>
      </details>
      <p className="text-[11px] text-muted">{t("disclaimer")}</p>
    </section>
  );
}

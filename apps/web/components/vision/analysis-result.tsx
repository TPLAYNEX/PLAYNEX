"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { CoachChat } from "./coach-chat";

export type ResultSection = { key: string; name: string; score10: number | null; max: number };
export type ResultData = {
  analysisId: string;
  stroke: string;
  videoUrl: string | null;
  photoUrl: string | null;
  contactT: number | null;
  overall10: number | null;
  band: string | null;
  partial: { evaluated: number } | null;
  objective: string | null;
  sections: ResultSection[];
  strengths: string[];
  improvements: string[];
  coachTip: string | null;
  warnings: string[];
  times: string[];
  suggestions: string[];
};

const fmt = (n: number) => n.toFixed(1).replace(".", ",");
/** «-0,20 s» → -0,2; «IMPACTO» → 0. */
const relOf = (label: string) => (label === "IMPACTO" ? 0 : Number(label.replace(/\s*s$/, "").replace(",", ".")));

/**
 * Resultado del golpe para el jugador: se entiende en 10 segundos. Golpe, vídeo, nota sobre 10 con
 * su clasificación, objetivo, 6 barras (al pulsarlas se pregunta al chat), hasta 3 fortalezas, hasta
 * 3 mejoras, un consejo, «Recomiéndame un ejercicio» y el chat «Pregunta sobre tu golpe».
 * Los datos técnicos completos quedan para los desplegables y la administración.
 */
export function AnalysisResult({ d, children }: { d: ResultData; children?: React.ReactNode }) {
  const t = useTranslations("Vision.result");
  const es = useLocale() === "es";
  const videoRef = useRef<HTMLVideoElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const [ask, setAsk] = useState<{ text: string; nonce: number } | null>(null);
  const question = (text: string) => {
    setAsk({ text, nonce: Date.now() });
    chatRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const seek = (label: string) => {
    const v = videoRef.current;
    if (!v || d.contactT === null) return;
    const rel = relOf(label);
    if (!Number.isFinite(rel)) return;
    v.currentTime = Math.max(0, d.contactT + rel);
    v.pause();
    v.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="space-y-4" data-testid="analysis-result">
      <section className="overflow-hidden rounded-3xl border border-brand/25 bg-[#0a1f24] text-white">
        <div className="p-5">
          <h1 className="text-2xl font-black" data-testid="vision-stroke">
            {d.stroke}
          </h1>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3 p-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-white/60">{t("overall")}</p>
            <p className="text-5xl font-black" data-testid="result-overall">
              {d.overall10 !== null ? fmt(d.overall10) : "—"}
              <span className="text-xl text-white/60"> / 10</span>
            </p>
          </div>
          {d.band ? (
            <p className="rounded-full bg-brand px-3 py-1 text-sm font-black text-brand-ink" data-testid="result-band">
              {d.band}
            </p>
          ) : null}
        </div>
        {d.partial ? <p className="px-5 pb-4 text-xs text-white/70">{t("partial", { n: d.partial.evaluated })}</p> : null}
        {d.videoUrl ? (
          <video ref={videoRef} src={d.videoUrl} controls playsInline preload="metadata" className="max-h-[36svh] w-full bg-black object-contain" />
        ) : d.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- fotograma privado con enlace temporal
          <img src={d.photoUrl} alt={t("photoAlt")} className="max-h-[36svh] w-full object-contain" />
        ) : null}
      </section>

      {es && (
        <nav aria-label="Tu análisis" className="grid grid-cols-3 gap-2 text-center text-sm font-bold">
          <a className="flex min-h-12 items-center justify-center rounded-xl bg-brand px-1 text-brand-ink" href="#corregir">Qué corregir</a>
          <a className="flex min-h-12 items-center justify-center rounded-xl border border-brand/50 px-1" href="#nota">Mi nota</a>
          <a className="flex min-h-12 items-center justify-center rounded-xl border border-brand/50 px-1" href="#dudas">Preguntar</a>
        </nav>
      )}
      {d.warnings.length ? (
        <ul className="space-y-1 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="result-warnings">
          {d.warnings.map((w) => (
            <li key={w}>⚠ {t(`warnings.${w}` as "warnings.partial")}</li>
          ))}
        </ul>
      ) : null}

      <div id="corregir" className="scroll-mt-24 space-y-3">
        <section className="rounded-3xl border border-brand/25 bg-surface p-5">
          <h2 className="text-xs font-black uppercase tracking-widest text-petrol">{es ? "Qué corregir" : t("improvements")}</h2>
          {d.improvements.length ? (
            <ol className="mt-2 space-y-2 text-sm" data-testid="result-improvements">
              {d.improvements.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <span aria-hidden="true" className="font-black text-petrol">{i + 1}.</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("noImprovements")}</p>
          )}
        </section>
      {children}
      {d.coachTip ? (
        <section className="rounded-3xl bg-brand p-5 text-brand-ink" data-testid="result-tip">
          <h2 className="text-xs font-black uppercase tracking-widest">{t("coachTip")}</h2>
          <p className="mt-1 text-lg font-bold">{d.coachTip}</p>
        </section>
      ) : null}
      </div>
      {d.objective ? (
        <section className="rounded-3xl border border-brand/25 bg-surface p-5">
          <h2 className="text-xs font-black uppercase tracking-widest text-petrol">{t("objective")}</h2>
          <p className="mt-1">{d.objective}</p>
        </section>
      ) : null}

      <section id="nota" className="scroll-mt-24 rounded-3xl border border-brand/25 bg-surface p-5">
        <h2 className="text-xs font-black uppercase tracking-widest text-petrol">{t("yourEvaluation")}</h2>
        <ul className="mt-3 space-y-2" data-testid="result-sections">
          {d.sections.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => question(s.score10 === null ? t("askNotEvaluable", { name: s.name }) : t("askWhy", { name: s.name, score: fmt(s.score10) }))}
                className="group min-h-12 w-full text-left"
                aria-label={t("askAria", { name: s.name })}
              >
                <span className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold group-hover:text-petrol">{s.name}</span>
                  <span className="font-black tabular-nums">{s.score10 === null ? t("notEvaluable") : `${fmt(s.score10)}/10`}</span>
                </span>
                <span className="mt-1 block h-2.5 overflow-hidden rounded-full bg-mist" aria-hidden="true">
                  <span className="block h-full rounded-full bg-brand transition-all duration-700" style={{ width: `${s.score10 === null ? 0 : s.score10 * 10}%` }} />
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">{t("tapHint")}</p>
      </section>

        <section className="rounded-3xl border border-brand/25 bg-surface p-5">
          <h2 className="text-xs font-black uppercase tracking-widest text-petrol">{t("strengths")}</h2>
          {d.strengths.length ? (
            <ul className="mt-2 space-y-2 text-sm" data-testid="result-strengths">
              {d.strengths.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <span aria-hidden="true" className="font-black text-brand">✓</span>
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("noStrengths")}</p>
          )}
        </section>

      <button type="button" onClick={() => question(t("askExercise"))} className="w-full rounded-full border-2 border-brand bg-surface px-4 py-3 font-black text-petrol hover:bg-brand/10" data-testid="result-exercise">
        {t("exerciseButton")}
      </button>

      <div id="dudas" ref={chatRef} className="scroll-mt-24">
        <CoachChat mode="analysis" analysisId={d.analysisId} suggestions={d.suggestions} times={d.times} onTime={d.videoUrl ? seek : undefined} ask={ask} />
      </div>
    </div>
  );
}

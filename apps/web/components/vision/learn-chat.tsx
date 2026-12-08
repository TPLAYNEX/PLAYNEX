"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { askVision, type LearnAnswer } from "@/app/actions/vision";
import { buttonClass, Textarea } from "@/components/ui";
import { Link } from "@/i18n/navigation";

const SUGGESTIONS = ["suggest1", "suggest2", "suggest3", "suggest4"] as const;

/** «¿Quieres aprender hoy?»: preguntas respondidas con la memoria de metodología y tus datos. */
export function LearnChat({ recent }: { recent: string[] }) {
  const t = useTranslations("Vision.learn");
  const ts = useTranslations("Vision.admin.strokes");
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<LearnAnswer[]>([]);
  const [pending, start] = useTransition();
  const nf = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

  const ask = (q: string) => {
    const text = q.trim();
    if (!text) return;
    start(async () => {
      const res = await askVision(text);
      setAnswers((a) => [res, ...a]);
      setQuestion("");
    });
  };

  return (
    <div className="space-y-6">
      <form
        className="space-y-3 rounded-2xl bg-white p-5 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="learn-q" className="block font-semibold">
          {t("label")}
        </label>
        <Textarea id="learn-q" rows={3} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t("placeholder")} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={buttonClass.primary} disabled={pending || question.trim().length < 2}>
            {pending ? t("searching") : t("ask")}
          </button>
          {SUGGESTIONS.map((k) => (
            <button key={k} type="button" className="rounded-full bg-mist px-3 py-1 text-xs font-semibold hover:bg-mist/70" onClick={() => ask(t(k))} disabled={pending}>
              {t(k)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">{t("honesty")}</p>
      </form>

      {answers.map((a, i) => (
        <article key={`${a.question}-${i}`} className="space-y-3 rounded-2xl bg-white p-5 shadow-sm" data-testid="learn-answer">
          <p className="text-sm text-muted">
            {t("youAsked")} <span className="font-semibold text-ink">«{a.question}»</span>
          </p>
          {a.error ? (
            <p className="text-sm text-red-800">{t(`errors.${a.error}` as "errors.generic")}</p>
          ) : a.answered ? (
            <>
              {a.ai ? <p className="whitespace-pre-line rounded-xl bg-mist p-3 text-sm">{a.ai}</p> : null}
              <div>
                <h2 className="text-lg font-bold text-petrol">{a.hits[0]!.title}</h2>
                <p className="mt-1 whitespace-pre-line text-sm">{a.hits[0]!.body}</p>
              </div>
              {a.mine.length ? (
                <div className="rounded-xl bg-brand/15 p-3 text-sm">
                  <p className="font-semibold">{t("yourData")}</p>
                  <ul className="mt-1 space-y-1">
                    {a.mine.map((m) => (
                      <li key={m.stroke}>
                        {ts(m.stroke as "derecha")}: {m.overall !== null ? `${nf.format(m.overall)} /10` : t("noScore")} ·{" "}
                        <Link href={`/vision/analysis/${m.analysisId}`} className="font-bold text-petrol hover:underline">
                          {t("seeAnalysis")}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {a.hits.length > 1 ? (
                <div>
                  <p className="text-sm font-semibold">{t("alsoRelated")}</p>
                  {a.hits.slice(1).map((h) => (
                    <details key={h.id} className="mt-2 rounded-xl bg-mist p-3 text-sm">
                      <summary className="cursor-pointer font-semibold">{h.title}</summary>
                      <p className="mt-1 whitespace-pre-line">{h.body}</p>
                    </details>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm">{t("notFound")}</p>
          )}
        </article>
      ))}

      {recent.length && !answers.length ? (
        <div>
          <p className="text-sm font-semibold">{t("recent")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {recent.map((q) => (
              <button key={q} type="button" className="rounded-full bg-white px-3 py-1 text-xs shadow-sm hover:bg-mist" onClick={() => ask(q)} disabled={pending}>
                {q}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

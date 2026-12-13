"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";
import { askVision, type LearnAnswer } from "@/app/actions/vision";
import { Link } from "@/i18n/navigation";

/**
 * «¿Qué quieres aprender hoy?» como chat abierto: las preguntas a la derecha, las respuestas
 * (memoria de metodología y tus datos) a la izquierda, y la caja de escribir abajo.
 */
export function LearnChat({
  recent,
  answers: controlled,
  onAnswersChange,
  headerActions,
}: {
  recent: string[];
  /** Conversación controlada desde fuera (chat flotante, para minimizar y guardar en el historial). */
  answers?: LearnAnswer[];
  onAnswersChange?: (fn: (a: LearnAnswer[]) => LearnAnswer[]) => void;
  headerActions?: ReactNode;
}) {
  const t = useTranslations("Vision.learn");
  const ts = useTranslations("Vision.admin.strokes");
  const [question, setQuestion] = useState("");
  const [own, setOwn] = useState<LearnAnswer[]>([]);
  const answers = controlled ?? own;
  const setAnswers = onAnswersChange ?? setOwn;
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);
  const nf = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [answers.length, asking]);

  const ask = (q: string) => {
    const text = q.trim();
    if (!text) return;
    setAsking(text);
    setQuestion("");
    start(async () => {
      const res = await askVision(text);
      setAnswers((a) => [...a, res]);
      setAsking(null);
    });
  };

  const bot = "max-w-[90%] space-y-3 rounded-2xl rounded-tl-md bg-mist p-4 text-sm";
  const me = "ml-auto max-w-[85%] rounded-2xl rounded-tr-md bg-brand px-4 py-2 text-sm font-semibold text-brand-ink";

  return (
    <section className="overflow-hidden rounded-3xl border border-brand/25 bg-surface" data-testid="learn-chat">
      <header className="flex items-center gap-3 border-b border-ink/10 px-5 py-4">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-brand-ink" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">{t("title")}</h2>
          <p className="text-xs text-muted">{t("chatHint")}</p>
        </div>
        {headerActions}
      </header>

      <div className="max-h-[28rem] space-y-3 overflow-y-auto px-5 py-4" aria-live="polite">
        <div className={bot}>
          <p>{t("welcome")}</p>
          {recent.length ? (
            <div>
              <p className="text-xs font-semibold text-muted">{t("recent")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {recent.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="rounded-full bg-surface px-3 py-1 text-xs ring-1 ring-ink/10 hover:ring-brand/50"
                    onClick={() => ask(q)}
                    disabled={pending}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {answers.map((a, i) => (
          <div key={`${a.question}-${i}`} className="space-y-3">
            <p className={me}>{a.question}</p>
            <article className={bot} data-testid="learn-answer">
              {a.error ? (
                <p className="text-red-800">{t(`errors.${a.error}` as "errors.generic")}</p>
              ) : a.answered ? (
                <>
                  {a.ai ? <p className="whitespace-pre-line">{a.ai}</p> : null}
                  {a.hits[0] && !a.ai ? (
                    <div>
                      <h3 className="font-bold text-petrol">{a.hits[0].title}</h3>
                      <p className="mt-1 whitespace-pre-line">{a.hits[0].body}</p>
                    </div>
                  ) : null}
                  {a.mine.length ? (
                    <div className="rounded-xl bg-brand/15 p-3">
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
                  {a.hits.length > (a.ai ? 0 : 1) ? (
                    <div>
                      <p className="font-semibold">{a.ai ? t("methodologyRef") : t("alsoRelated")}</p>
                      {a.hits.slice(a.ai ? 0 : 1).map((h) => (
                        <details key={h.id} className="mt-2 rounded-xl bg-surface p-3">
                          <summary className="cursor-pointer font-semibold">{h.title}</summary>
                          <p className="mt-1 whitespace-pre-line">{h.body}</p>
                        </details>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : (
                <p>{t("notFound")}</p>
              )}
            </article>
          </div>
        ))}

        {asking ? (
          <div className="space-y-3">
            <p className={me}>{asking}</p>
            <p className={`${bot} text-muted`}>{t("searching")}</p>
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      <form
        className="flex items-end gap-2 border-t border-ink/10 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="learn-q" className="sr-only">
          {t("label")}
        </label>
        <textarea
          id="learn-q"
          rows={1}
          maxLength={500}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(question);
            }
          }}
          placeholder={t("placeholder")}
          className="min-h-11 flex-1 resize-none rounded-2xl border border-ink/15 px-4 py-2.5 text-base outline-none focus:border-brand"
        />
        <button
          type="submit"
          className="flex h-11 shrink-0 items-center justify-center rounded-full bg-brand px-4 text-sm font-bold text-brand-ink disabled:opacity-40"
          disabled={pending || question.trim().length < 2}
        >
          {t("ask")}
        </button>
      </form>
    </section>
  );
}

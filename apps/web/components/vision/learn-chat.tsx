"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";
import { askVision, type LearnAnswer } from "@/app/actions/vision";
import type { AiSource } from "@/lib/ai-types";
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
  const [conversationId, setConversationId] = useState<string | null>(null);
  // Al cerrar la conversación (lista vacía) se empieza una nueva
  useEffect(() => {
    if (!answers.length) setConversationId(null);
  }, [answers.length]);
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

  /** IA propia en directo. Devuelve false si el servidor de IA no está disponible. */
  const askAi = async (text: string): Promise<boolean> => {
    const res = await fetch("/api/ai/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Si la conversación empezó con el resumen de un golpe, la IA lo tiene en cuenta
      body: JSON.stringify({ message: text, conversationId, web: "auto", context: answers.find((a) => a.intro)?.ai ?? undefined }),
    }).catch(() => null);
    if (!res || res.status === 503 || !res.body) return false;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const patch = (fn: (a: LearnAnswer) => LearnAnswer) => setAnswers((list) => list.map((a) => (a.id === id ? fn(a) : a)));
    if (!res.ok) {
      setAnswers((a) => [...a, { id, question: text, hits: [], mine: [], answered: false, error: res.status === 401 ? "notLoggedIn" : res.status === 429 ? "vision_rate_limited" : "generic" }]);
      return true;
    }
    setAnswers((a) => [...a, { id, question: text, hits: [], mine: [], answered: true, ai: "", sources: [], streaming: true }]);
    setAsking(null);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let i: number;
      while ((i = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        const ev = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (!ev || data === undefined) continue;
        let v: unknown;
        try {
          v = JSON.parse(data);
        } catch {
          continue;
        }
        if (ev === "token") patch((a) => ({ ...a, ai: (a.ai ?? "") + String(v) }));
        else if (ev === "sources") patch((a) => ({ ...a, sources: v as LearnAnswer["sources"] }));
        else if (ev === "status") patch((a) => ({ ...a, ai: a.ai || "" }));
        else if (ev === "conversation" && typeof v === "string") setConversationId(v);
        else if (ev === "error") patch((a) => ({ ...a, error: a.ai ? undefined : "generic" }));
      }
    }
    patch((a) => ({ ...a, streaming: false, answered: Boolean(a.ai) || a.answered }));
    return true;
  };

  const ask = (q: string) => {
    const text = q.trim();
    if (!text) return;
    setAsking(text);
    setQuestion("");
    start(async () => {
      // Primero la IA propia; si no está encendida, la memoria de la metodología (como hasta ahora)
      const done = await askAi(text);
      if (!done) {
        const res = await askVision(text);
        setAnswers((a) => [...a, res]);
      }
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
            {a.question ? <p className={me}>{a.question}</p> : null}
            <article className={bot} data-testid="learn-answer">
              {a.error ? (
                <p className="text-red-800">{t(`errors.${a.error}` as "errors.generic")}</p>
              ) : a.answered ? (
                <>
                  {a.intro && a.streaming && !a.ai ? <p className="text-muted">{t("introLoading")}</p> : null}
                  {a.ai !== undefined && a.ai !== null ? (
                    <p className="whitespace-pre-line">
                      <RichText text={a.ai} />
                      {a.streaming ? <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-petrol align-middle" aria-hidden="true" /> : null}
                    </p>
                  ) : null}
                  {a.sources?.length ? <SourceList sources={a.sources} /> : null}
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

/** Texto de la IA con los enlaces [título](url) y las **negritas** convertidos. */
export function RichText({ text }: { text: string }) {
  // Formato sencillo: títulos «#» en negrita, viñetas «-»/«*» como «•», sin líneas «---»
  const clean = text
    .replace(/^#{1,6}\s*(.+?)\s*#*$/gm, "**$1**")
    .replace(/^(\s*)[-*]\s+/gm, "$1• ")
    .replace(/^\s*-{3,}\s*$/gm, "");
  const parts = clean.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(p);
        if (link)
          return (
            <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer" className="font-semibold text-petrol underline">
              {link[1]}
            </a>
          );
        if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

/** De dónde sale la respuesta: memoria de PuntoLab, conocimientos propios, internet o memoria del usuario. */
function SourceList({ sources }: { sources: AiSource[] }) {
  const t = useTranslations("Vision.learn.sources");
  const groups = (["playnex", "own", "approved_external", "web", "user_memory"] as const)
    .map((k) => ({ k, items: sources.filter((s) => s.kind === k) }))
    .filter((g) => g.items.length);
  return (
    <div className="space-y-1.5 rounded-xl bg-surface p-3 text-xs" data-testid="ai-sources">
      {groups.map((g) => (
        <div key={g.k}>
          <p className="font-bold text-petrol">{t(g.k)}</p>
          <ul className="mt-0.5 space-y-0.5">
            {g.items.map((s) => (
              <li key={s.ref}>
                {s.kind === "web" ? null : <><span className="text-muted">[{s.ref}]</span>{" "}</>}
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-petrol">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

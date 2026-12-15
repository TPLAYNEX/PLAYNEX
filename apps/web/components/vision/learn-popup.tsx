"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { LearnAnswer } from "@/app/actions/vision";
import { Link, usePathname } from "@/i18n/navigation";
import { LearnChat } from "./learn-chat";

type Conversation = { at: string; answers: LearnAnswer[] };

const CURRENT = "playnex:learn:current";
const HISTORY = "playnex:learn:history";
const MAX_HISTORY = 20;

// El almacenamiento del navegador puede no estar disponible: nunca debe romper el chat
const read = <T,>(storage: "local" | "session", key: string, fallback: T): T => {
  try {
    const raw = (storage === "local" ? localStorage : sessionStorage).getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (storage: "local" | "session", key: string, value: unknown) => {
  try {
    (storage === "local" ? localStorage : sessionStorage).setItem(key, JSON.stringify(value));
  } catch {
    /* sin almacenamiento: se sigue sin guardar */
  }
};

/**
 * Botones flotantes abajo a la derecha en todas las páginas:
 *  - «Nuevo análisis» (va a subir un vídeo).
 *  - «¿Qué quieres aprender hoy?»: abre el chat. «Minimizar» lo esconde y la conversación sigue
 *    guardada; «Cerrar» la pasa al historial y empieza una nueva. El historial se ve desde el chat.
 * En Vision no sale el chat, porque allí ya está abierto en la página.
 */
export function LearnPopup() {
  const t = useTranslations("Vision.learn");
  const tv = useTranslations("Vision");
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [answers, setAnswersState] = useState<LearnAnswer[]>([]);
  const [history, setHistory] = useState<Conversation[]>([]);
  const [shown, setShown] = useState<Conversation | null>(null);
  const pathname = usePathname();
  // En el informe de un análisis, el chat empieza con un resumen de ese golpe
  const analysisId = /^\/vision\/analysis\/([0-9a-f-]{36})$/i.exec(pathname)?.[1] ?? null;
  const loadingIntro = useRef<string | null>(null);

  // Recupera la conversación minimizada y el historial
  useEffect(() => {
    setAnswersState(read<LearnAnswer[]>("session", CURRENT, []));
    setHistory(read<Conversation[]>("local", HISTORY, []));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const setAnswers = (fn: (a: LearnAnswer[]) => LearnAnswer[]) =>
    setAnswersState((prev) => {
      const next = fn(prev);
      write("session", CURRENT, next);
      return next;
    });

  /** Pide a la IA el resumen del golpe (unas 10 líneas y una pregunta) y lo pone como primer mensaje. */
  const startIntro = async (id: string) => {
    if (loadingIntro.current === id) return;
    loadingIntro.current = id;
    const key = `intro-${id}`;
    // Se ve enseguida que se está preparando (la IA mira el vídeo y tarda unos segundos)
    setAnswers((a) => [{ id: key, intro: id, question: "", hits: [], mine: [], answered: true, ai: "", sources: [], streaming: true }, ...a.filter((x) => x.id !== key)]);
    const patch = (fn: (a: LearnAnswer) => LearnAnswer) => setAnswers((list) => list.map((a) => (a.id === key ? fn(a) : a)));
    const res = await fetch("/api/ai/analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ analysisId: id, mode: "intro" }),
    }).catch(() => null);
    if (!res?.ok || !res.body) {
      loadingIntro.current = null;
      patch((a) => ({ ...a, streaming: false, answered: false, error: res?.status === 401 ? "notLoggedIn" : "introFailed" }));
      return;
    }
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
        if (data === undefined) continue;
        if (ev === "error") {
          patch((a) => (a.ai ? a : { ...a, error: "introFailed" }));
          continue;
        }
        if (ev !== "token") continue;
        try {
          const tok = JSON.parse(data) as string;
          patch((a) => ({ ...a, ai: (a.ai ?? "") + tok }));
        } catch {
          /* bloque incompleto */
        }
      }
    }
    // Si no ha llegado nada, se avisa (y se puede reintentar)
    patch((a) => ({ ...a, streaming: false, ...(a.ai ? {} : { answered: false, error: a.error ?? "introFailed" }) }));
    loadingIntro.current = null;
  };

  // Al abrir el chat en un análisis: si la conversación no va ya de este golpe, se guarda la anterior
  // en el historial y se empieza con el resumen del golpe
  useEffect(() => {
    if (!open || !analysisId || view !== "chat") return;
    const existing = answers.find((a) => a.intro === analysisId);
    if (existing && !existing.error) return;
    if (existing) {
      void startIntro(analysisId);
      return;
    }
    if (answers.length) {
      const next = [{ at: new Date().toISOString(), answers }, ...history].slice(0, MAX_HISTORY);
      setHistory(next);
      write("local", HISTORY, next);
      setAnswersState([]);
      write("session", CURRENT, []);
    }
    void startIntro(analysisId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, analysisId, view]);

  const minimize = () => setOpen(false);
  const close = () => {
    if (answers.length) {
      const next = [{ at: new Date().toISOString(), answers }, ...history].slice(0, MAX_HISTORY);
      setHistory(next);
      write("local", HISTORY, next);
    }
    setAnswersState([]);
    write("session", CURRENT, []);
    setView("chat");
    setShown(null);
    setOpen(false);
  };

  const showChat = !(pathname === "/vision" || pathname.startsWith("/vision/learn"));
  const showNew = !pathname.startsWith("/vision/new");
  if (!showChat && !showNew) return null;
  const fab = "flex items-center gap-2 rounded-full px-4 py-3 text-sm font-bold shadow-[0_10px_30px_-8px_rgb(0_0_0/0.6)] transition hover:brightness-110";
  const iconBtn = "flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-mist hover:text-ink";
  const df = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  const actions = (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" className={iconBtn} onClick={() => { setView(view === "history" ? "chat" : "history"); setShown(null); }} aria-label={t("history")} title={t("history")} data-testid="learn-history-button">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5M12 7v5l3 2" />
        </svg>
      </button>
      <button type="button" className={iconBtn} onClick={minimize} aria-label={t("minimize")} title={t("minimize")} data-testid="learn-minimize">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
          <path d="M5 18h14" />
        </svg>
      </button>
      <button type="button" className={iconBtn} onClick={close} aria-label={t("close")} title={t("close")} data-testid="learn-close">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );

  return (
    <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-40 flex flex-col items-end gap-3 md:bottom-4">
      {showChat ? (
        // El chat sigue montado al minimizar: así no se pierde lo escrito
        <div className={open ? "w-[min(26rem,calc(100vw-2rem))] shadow-2xl" : "hidden"} role="dialog" aria-label={t("title")} data-testid="learn-popup">
          {view === "chat" ? (
            <LearnChat recent={[]} answers={answers} onAnswersChange={setAnswers} headerActions={actions} />
          ) : (
            <section className="overflow-hidden rounded-3xl border border-brand/25 bg-surface" data-testid="learn-history">
              <header className="flex items-center gap-3 border-b border-ink/10 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <h2 className="font-bold">{t("history")}</h2>
                  <p className="text-xs text-muted">{t("historyHint")}</p>
                </div>
                {actions}
              </header>
              <div className="max-h-[28rem] overflow-y-auto px-5 py-4 text-sm">
                {shown ? (
                  <div className="space-y-3">
                    <button type="button" className="text-xs font-bold text-petrol hover:underline" onClick={() => setShown(null)}>
                      ← {t("history")}
                    </button>
                    {shown.answers.map((a, i) => (
                      <div key={i} className="space-y-2">
                        {a.question ? <p className="ml-auto max-w-[85%] rounded-2xl rounded-tr-md bg-brand px-4 py-2 font-semibold text-brand-ink">{a.question}</p> : null}
                        <div className="max-w-[90%] whitespace-pre-line rounded-2xl rounded-tl-md bg-mist p-3">
                          {a.ai ?? (a.hits[0] ? `${a.hits[0].title}\n${a.hits[0].body}` : t("notFound"))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : history.length ? (
                  <ul className="divide-y divide-ink/10">
                    {history.map((c, i) => (
                      <li key={`${c.at}-${i}`}>
                        <button type="button" className="w-full py-2 text-left hover:text-petrol" onClick={() => setShown(c)}>
                          <span className="block font-semibold">{c.answers.find((x) => x.question)?.question ?? (c.answers[0]?.ai ?? "").slice(0, 80)}</span>
                          <span className="block text-xs text-muted">
                            {df.format(new Date(c.at))} · {t("historyCount", { n: c.answers.length })}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted">{t("historyEmpty")}</p>
                )}
              </div>
            </section>
          )}
        </div>
      ) : null}

      {showNew && !open ? (
        <Link href="/vision/new" className={`${fab} hidden border border-brand/40 bg-surface text-ink md:flex`} data-testid="new-analysis-fab">
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-petrol" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 10l5-3v10l-5-3M4 7h11v10H4z" />
          </svg>
          <span className="hidden sm:inline">{tv("newAnalysis")}</span>
          <span className="sr-only sm:hidden">{tv("newAnalysis")}</span>
        </Link>
      ) : null}

      {showChat && !open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`${fab} relative bg-gradient-to-r from-brand to-[#2ad4e0] text-brand-ink`}
          data-testid="learn-popup-button"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
          <span className="hidden sm:inline">{answers.length ? t("resume") : t("title")}</span>
          <span className="sr-only sm:hidden">{t("title")}</span>
          {answers.length ? <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-paper bg-red-500" aria-hidden="true" /> : null}
        </button>
      ) : null}
    </div>
  );
}

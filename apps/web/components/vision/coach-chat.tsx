"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { askVision } from "@/app/actions/vision";
import { Link } from "@/i18n/navigation";
import { Markdown } from "./markdown";

type Msg = { id: string; role: "user" | "assistant"; content: string; streaming?: boolean; error?: string };
type Conv = { id: string; title: string; updated_at: string };

const STORE_KEY = "gnohub-coach-conversation";
const readStore = () => {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
};
const writeStore = (v: string | null) => {
  try {
    if (v) localStorage.setItem(STORE_KEY, v);
    else localStorage.removeItem(STORE_KEY);
  } catch {
    /* sin almacenamiento local: no pasa nada */
  }
};

/**
 * Chat con OpenAI en directo, compartido por:
 *  - ENTRENADOR IA (mode «general»): historial (nueva, continuar, renombrar, eliminar, buscar),
 *    persistente entre sesiones; a pantalla completa o en la ventana flotante.
 *  - «PREGUNTA SOBRE TU GOLPE» (mode «analysis»): una conversación por análisis, con preguntas
 *    sugeridas y botones a los instantes del vídeo que existen.
 * Respuestas en directo, detener, regenerar, copiar, formato enriquecido y desplazamiento
 * automático solo si el usuario está al final.
 */
export function CoachChat({
  mode,
  analysisId,
  suggestions,
  times,
  onTime,
  ask,
  fullPage = false,
  compact = false,
}: {
  mode: "general" | "analysis";
  analysisId?: string;
  suggestions: string[];
  times?: string[];
  onTime?: (label: string) => void;
  /** Pregunta enviada desde fuera (p. ej. al pulsar una puntuación). */
  ask?: { text: string; nonce: number } | null;
  fullPage?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("Vision.coach");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [convs, setConvs] = useState<Conv[]>([]);
  const [search, setSearch] = useState("");
  const [showList, setShowList] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const loadConv = useCallback(async (q: string) => {
    const res = await fetch(`/api/ai/conversations?${q}`, { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { conversation: { id: string } | null; messages: { id: number; role: "user" | "assistant"; content: string }[] } | null;
    if (j?.conversation) {
      setConversationId(j.conversation.id);
      setMessages(j.messages.map((m) => ({ id: String(m.id), role: m.role, content: m.content })));
    } else if (mode === "general") writeStore(null);
    setLoaded(true);
  }, [mode]);

  const loadList = useCallback(async (q = "") => {
    if (mode !== "general") return;
    const res = await fetch(`/api/ai/conversations?q=${encodeURIComponent(q)}`, { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { conversations?: Conv[] } | null;
    setConvs(j?.conversations ?? []);
  }, [mode]);

  // Al abrir: la conversación del análisis o la última del Entrenador IA
  useEffect(() => {
    if (mode === "analysis" && analysisId) void loadConv(`analysis=${analysisId}`);
    else {
      const saved = readStore();
      if (saved) void loadConv(`id=${saved}`);
      else setLoaded(true);
      void loadList();
    }
  }, [mode, analysisId, loadConv, loadList]);

  useEffect(() => {
    const h = setTimeout(() => void loadList(search), 300);
    return () => clearTimeout(h);
  }, [search, loadList]);

  // Desplazamiento automático controlado: solo si el usuario está cerca del final
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Campo multilínea que crece con el texto
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [input]);

  const send = useCallback(
    async (text: string, opts: { regenerate?: boolean; look?: boolean } = {}) => {
      if (busy) return;
      const q = text.trim();
      if (!opts.regenerate && q.length < 2) return;
      setBusy(true);
      stick.current = true;
      const aid = `a-${Date.now()}`;
      setMessages((m) => {
        const base = opts.regenerate ? m.slice(0, m[m.length - 1]?.role === "assistant" ? -1 : m.length) : [...m, { id: `u-${Date.now()}`, role: "user" as const, content: q }];
        return [...base, { id: aid, role: "assistant", content: "", streaming: true }];
      });
      setInput("");
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const patch = (fn: (x: Msg) => Msg) => setMessages((list) => list.map((x) => (x.id === aid ? fn(x) : x)));
      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ message: q, conversationId, analysisId: mode === "analysis" ? analysisId : undefined, regenerate: Boolean(opts.regenerate), look: Boolean(opts.look) }),
          signal: ctrl.signal,
        });
        if (res.status === 503 && mode === "general" && !opts.regenerate) {
          // IA no disponible: responde la memoria de GNOHUB (como siempre), sin inventar
          const r = await askVision(q);
          const txt = r.ai ?? (r.hits.length ? r.hits.map((h) => `**${h.title}**\n\n${h.body || h.snippet}`).join("\n\n") : t("notInMemory"));
          patch((x) => ({ ...x, content: txt, streaming: false }));
          return;
        }
        if (!res.ok || !res.body) {
          patch((x) => ({ ...x, streaming: false, error: res.status === 429 ? "limit" : res.status === 503 ? "offline" : "generic" }));
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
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
            if (ev === "token") patch((x) => ({ ...x, content: x.content + String(v) }));
            else if (ev === "conversation" && typeof v === "string") {
              setConversationId(v);
              if (mode === "general") writeStore(v);
            } else if (ev === "error") patch((x) => ({ ...x, error: x.content ? undefined : "generic" }));
          }
        }
      } catch {
        /* detenido por el usuario o sin conexión: se queda lo recibido */
      } finally {
        patch((x) => ({ ...x, streaming: false, error: x.error ?? (x.content ? undefined : ctrl.signal.aborted ? "stopped" : "generic") }));
        abortRef.current = null;
        setBusy(false);
        if (mode === "general") void loadList(search);
      }
    },
    [busy, conversationId, analysisId, mode, loadList, search, t],
  );

  // Preguntas que llegan de fuera (puntuaciones, «Recomiéndame un ejercicio»)
  const lastAsk = useRef<number | null>(null);
  useEffect(() => {
    if (ask && loaded && ask.nonce !== lastAsk.current) {
      lastAsk.current = ask.nonce;
      void send(ask.text);
    }
  }, [ask, loaded, send]);

  const stop = () => abortRef.current?.abort();
  const newChat = () => {
    stop();
    setMessages([]);
    setConversationId(null);
    writeStore(null);
    setShowList(false);
    taRef.current?.focus();
  };
  const open = (id: string) => {
    stop();
    writeStore(id);
    setShowList(false);
    void loadConv(`id=${id}`);
  };
  const rename = async (id: string, title: string) => {
    setRenaming(null);
    if (!title.trim()) return;
    await fetch("/api/ai/conversations", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, title }) }).catch(() => null);
    void loadList(search);
  };
  const remove = async (id: string) => {
    await fetch(`/api/ai/conversations?id=${id}`, { method: "DELETE" }).catch(() => null);
    if (id === conversationId) newChat();
    void loadList(search);
  };
  const copy = async (m: Msg) => {
    try {
      await navigator.clipboard.writeText(m.content);
      setCopied(m.id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* el navegador no deja copiar */
    }
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const height = fullPage ? "h-[calc(100dvh-14rem)] min-h-[420px]" : compact ? "h-[60vh]" : "max-h-[520px] min-h-[220px]";

  return (
    <section className="flex overflow-hidden rounded-3xl border border-brand/25 bg-surface" data-testid={mode === "analysis" ? "analysis-chat" : "coach-chat"}>
      {mode === "general" && (fullPage || showList) ? (
        <aside className={`${showList ? "flex" : "hidden"} w-full flex-col border-r border-ink/10 md:flex md:w-64`} aria-label={t("history")}>
          <div className="space-y-2 p-3">
            <button type="button" onClick={newChat} className="w-full rounded-full bg-brand px-3 py-2 text-sm font-bold text-brand-ink">
              + {t("newChat")}
            </button>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="w-full rounded-xl border border-ink/15 px-3 py-1.5 text-sm" />
          </div>
          <ul className="flex-1 space-y-1 overflow-y-auto px-2 pb-3 text-sm" data-testid="coach-history">
            {convs.map((c) => (
              <li key={c.id} className={`group rounded-xl ${c.id === conversationId ? "bg-mist" : "hover:bg-mist/60"}`}>
                {renaming === c.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void rename(c.id, String(new FormData(e.currentTarget).get("title") ?? ""));
                    }}
                    className="p-1"
                  >
                    <input name="title" defaultValue={c.title} autoFocus aria-label={t("rename")} className="w-full rounded-lg border border-ink/15 px-2 py-1 text-sm" onBlur={(e) => void rename(c.id, e.currentTarget.value)} />
                  </form>
                ) : (
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => open(c.id)} className="min-w-0 flex-1 truncate px-2 py-2 text-left">
                      {c.title || t("untitled")}
                    </button>
                    <button type="button" onClick={() => setRenaming(c.id)} className="px-1 text-xs text-muted hover:text-ink" aria-label={`${t("rename")}: ${c.title}`}>
                      ✎
                    </button>
                    <button type="button" onClick={() => void remove(c.id)} className="px-1 text-xs text-red-700" aria-label={`${t("delete")}: ${c.title}`}>
                      ✕
                    </button>
                  </div>
                )}
              </li>
            ))}
            {!convs.length ? <li className="px-2 text-xs text-muted">{t("noHistory")}</li> : null}
          </ul>
        </aside>
      ) : null}

      <div className={`${showList ? "hidden md:flex" : "flex"} min-w-0 flex-1 flex-col`}>
        <header className="flex items-center gap-2 border-b border-ink/10 px-4 py-3">
          {mode === "general" ? (
            <button type="button" onClick={() => setShowList((v) => !v)} className={`${fullPage ? "md:hidden" : ""} rounded-full bg-mist px-2 py-1 text-xs font-bold`} aria-expanded={showList}>
              ☰ {t("history")}
            </button>
          ) : null}
          <h2 className="min-w-0 flex-1 truncate font-black text-petrol">{mode === "analysis" ? t("analysisTitle") : t("title")}</h2>
          {mode === "general" && !fullPage ? (
            <Link href="/vision/learn" className="text-xs font-bold text-petrol underline">
              {t("fullScreen")}
            </Link>
          ) : null}
          {mode === "general" ? (
            <button type="button" onClick={newChat} className="text-xs font-bold text-petrol underline">
              {t("newChat")}
            </button>
          ) : null}
        </header>

        <div ref={scrollRef} onScroll={onScroll} className={`${height} space-y-4 overflow-y-auto p-4`} aria-live="polite">
          {!messages.length ? (
            <div className="space-y-3">
              <p className="rounded-2xl rounded-tl-md bg-mist p-4 text-sm">{mode === "analysis" ? t("analysisWelcome") : t("welcome")}</p>
              <div className="flex flex-wrap gap-2" data-testid="chat-suggestions">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => void send(s)} disabled={busy || !loaded} className="rounded-full border border-brand/40 px-3 py-1.5 text-left text-sm hover:bg-brand/10 disabled:opacity-50">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {messages.map((m) =>
            m.role === "user" ? (
              <p key={m.id} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-brand px-4 py-2 text-sm font-semibold text-brand-ink">
                {m.content}
              </p>
            ) : (
              <div key={m.id} className="max-w-[95%] space-y-2">
                <div className="rounded-2xl rounded-tl-md bg-mist p-4 text-sm">
                  {m.content ? <Markdown text={m.content} times={times} onTime={onTime} /> : null}
                  {m.streaming && !m.content ? (
                    <span className="inline-flex gap-1" aria-label={t("typing")}>
                      <span className="h-2 w-2 animate-bounce rounded-full bg-petrol" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-petrol [animation-delay:150ms]" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-petrol [animation-delay:300ms]" />
                    </span>
                  ) : null}
                  {m.error ? <p className="mt-1 text-xs text-red-700">{t(`errors.${m.error}` as "errors.generic")}</p> : null}
                </div>
                {!m.streaming && m.content ? (
                  <div className="flex gap-3 text-xs text-muted">
                    <button type="button" onClick={() => void copy(m)} className="hover:text-ink">
                      {copied === m.id ? t("copied") : t("copy")}
                    </button>
                    {m.id === lastAssistant?.id && conversationId ? (
                      <button type="button" onClick={() => void send("", { regenerate: true })} disabled={busy} className="hover:text-ink">
                        {t("regenerate")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ),
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
          className="flex items-end gap-2 border-t border-ink/10 p-3"
        >
          <textarea
            ref={taRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(input);
              }
            }}
            rows={1}
            maxLength={12000}
            aria-label={mode === "analysis" ? t("analysisPlaceholder") : t("placeholder")}
            placeholder={mode === "analysis" ? t("analysisPlaceholder") : t("placeholder")}
            className="min-h-11 flex-1 resize-none rounded-2xl border border-ink/15 px-4 py-2.5 text-base outline-none focus:border-brand"
          />
          {busy ? (
            <button type="button" onClick={stop} className="flex h-11 shrink-0 items-center rounded-full bg-ink px-4 text-sm font-bold text-white">
              {t("stop")}
            </button>
          ) : (
            <button type="submit" disabled={input.trim().length < 2 || !loaded} className="flex h-11 shrink-0 items-center rounded-full bg-brand px-4 text-sm font-bold text-brand-ink disabled:opacity-40">
              {t("send")}
            </button>
          )}
        </form>
      </div>
    </section>
  );
}

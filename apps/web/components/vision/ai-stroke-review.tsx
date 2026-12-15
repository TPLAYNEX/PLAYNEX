"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { buttonClass } from "@/components/ui";
import { RichText } from "@/components/vision/learn-chat";

type Mode = "complement" | "summary";

/** Pide a la IA el texto del análisis y lo va mostrando según llega. */
function useAiText(analysisId: string, mode: Mode, initial: string | null, withPosition = false) {
  const [text, setText] = useState<string>(initial ?? "");
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">(initial ? "done" : "idle");

  async function run() {
    setState("loading");
    setText("");
    const res = await fetch("/api/ai/analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ analysisId, mode, withPosition }),
    }).catch(() => null);
    if (!res?.ok || !res.body) {
      setState("error");
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let got = "";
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
        if (ev !== "token" || data === undefined) continue;
        try {
          got += JSON.parse(data);
          setText(got);
        } catch {
          /* bloque incompleto */
        }
      }
    }
    setState(got ? "done" : "error");
  }

  return { text, state, run };
}

/**
 * Complemento de la IA: se genera solo al abrir el informe (una vez por análisis, luego se guarda)
 * y completa el análisis medido con lo que se ve en la foto del impacto, el porqué y ejercicios.
 */
export function AiStrokeComplement({ analysisId, initial }: { analysisId: string; initial: string | null }) {
  const t = useTranslations("Vision.aiReview");
  const { text, state, run } = useAiText(analysisId, "complement", initial);
  const started = useRef(false);
  useEffect(() => {
    if (!initial && !started.current) {
      started.current = true;
      void run();
    }
    // Solo al abrir el informe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="mt-6 rounded-2xl border border-brand/30 bg-surface/90 p-5 shadow-sm" data-testid="ai-stroke-complement">
      <h2 className="text-lg font-black text-petrol">{t("complementTitle")}</h2>
      <p className="text-xs text-muted">{t("complementHint")}</p>
      {state === "loading" && !text ? <p className="mt-4 animate-pulse text-sm text-muted">{t("loading")}</p> : null}
      {state === "error" ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-red-600">{t("error")}</p>
          <button type="button" onClick={run} className={buttonClass.secondary}>
            {t("retry")}
          </button>
        </div>
      ) : null}
      {text ? (
        <div className="mt-4 whitespace-pre-line text-sm leading-relaxed">
          <RichText text={text} />
        </div>
      ) : null}
      {state === "done" ? <p className="mt-4 text-[11px] text-muted">{t("disclaimer")}</p> : null}
    </section>
  );
}

/** Botón «Análisis con IA»: resume el análisis realizado (opcional; una vez por análisis, luego se guarda). */
export function AiStrokeSummary({ analysisId, initial, withPosition = false }: { analysisId: string; initial: string | null; withPosition?: boolean }) {
  const t = useTranslations("Vision.aiReview");
  const { text, state, run } = useAiText(analysisId, "summary", initial, withPosition);

  return (
    <section className="mt-4 rounded-2xl border border-brand/30 bg-surface/90 p-4 shadow-sm" data-testid="ai-stroke-summary">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-black text-petrol">{t("title")}</h2>
          <p className="text-xs text-muted">{t("hint")}</p>
        </div>
        {state === "idle" || state === "error" ? (
          <button type="button" onClick={run} className={buttonClass.primary}>
            {t("button")}
          </button>
        ) : null}
      </div>
      {state === "loading" && !text ? <p className="mt-3 animate-pulse text-sm text-muted">{t("summaryLoading")}</p> : null}
      {state === "error" ? <p className="mt-2 text-sm text-red-600">{t("error")}</p> : null}
      {text ? (
        <div className="mt-3 whitespace-pre-line text-sm leading-relaxed">
          <RichText text={text} />
        </div>
      ) : null}
    </section>
  );
}

"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { buttonClass } from "@/components/ui";
import { RichText } from "@/components/vision/learn-chat";

/**
 * «Análisis con IA» del informe de Vision: la IA mira la foto del impacto y los datos medidos y
 * explica el golpe y cómo mejorarlo. Se pide una vez por análisis y queda guardado.
 */
export function AiStrokeReview({ analysisId, initial }: { analysisId: string; initial: string | null }) {
  const t = useTranslations("Vision.aiReview");
  const [text, setText] = useState<string>(initial ?? "");
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">(initial ? "done" : "idle");

  async function run() {
    setState("loading");
    setText("");
    const res = await fetch("/api/ai/analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ analysisId }),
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
        if (!ev || data === undefined) continue;
        try {
          const v = JSON.parse(data);
          if (ev === "token") {
            got += v;
            setText(got);
          }
          if (ev === "error") setState("error");
        } catch {
          /* bloque incompleto */
        }
      }
    }
    setState(got ? "done" : "error");
  }

  return (
    <section className="mt-6 rounded-2xl border border-brand/30 bg-surface/90 p-5 shadow-sm" data-testid="ai-stroke-review">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-petrol">{t("title")}</h2>
          <p className="text-xs text-muted">{t("hint")}</p>
        </div>
        {state === "idle" || state === "error" ? (
          <button type="button" onClick={run} className={buttonClass.primary}>
            {t("button")}
          </button>
        ) : null}
      </div>
      {state === "loading" && !text ? <p className="mt-4 animate-pulse text-sm text-muted">{t("loading")}</p> : null}
      {state === "error" ? <p className="mt-3 text-sm text-red-600">{t("error")}</p> : null}
      {text ? (
        <div className="mt-4 whitespace-pre-line text-sm leading-relaxed">
          <RichText text={text} />
        </div>
      ) : null}
      {state === "done" ? <p className="mt-4 text-[11px] text-muted">{t("disclaimer")}</p> : null}
    </section>
  );
}

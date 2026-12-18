"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { buttonClass, Card } from "@/components/ui";
import { Link, useRouter } from "@/i18n/navigation";

type Job = { status: string; stage: string | null; attempts: number; errorCode: string | null; errorMessage: string | null; elapsedMs?: number | null };

/** Fases que se enseñan; las tres primeras ya se hicieron en el móvil antes de guardar. */
const STEPS = ["video", "body", "phases", "biomech", "generating", "saving"] as const;
const stepOf = (j: Job): number => {
  if (j.status === "completed") return STEPS.length;
  if (j.status === "finishing" || j.stage === "saving" || j.stage === "save_retry" || j.stage === "recovering") return 5;
  if (j.stage === "generating") return 4;
  return 3; // en cola o preparando la memoria biomecánica
};

/**
 * Progreso REAL de la evaluación con OpenAI (en segundo plano). Consulta el estado cada 3 s; al
 * terminar recarga el informe. Nunca se queda cargando sin explicación: enseña el tiempo, avisa si
 * tarda más de lo normal y, si hay un error, lo explica y deja reintentar (sin duplicar cobros).
 */
export function AnalysisProgress({ analysisId, stroke, initial }: { analysisId: string; stroke: string; initial: Job }) {
  const t = useTranslations("Vision.progress");
  const router = useRouter();
  const [job, setJob] = useState<Job>(initial);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const started = useRef(Date.now());
  const statusRef = useRef(initial.status);

  useEffect(() => {
    let live = true;
    // En cola sin lanzar (p. ej. se cerró la pantalla justo al guardar): se lanza ahora.
    // Guardado fallido con la evaluación ya pagada: se recupera sola, SIN volver a pagar.
    if (initial.status === "queued" || (initial.status === "failed" && initial.errorCode === "save_failed"))
      void fetch("/api/ai/visual", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ analysisId }) })
        .then((r) => r.json())
        .then((j: Job) => {
          if (!live) return;
          statusRef.current = j.status;
          setJob(j);
          if (j.status === "completed") router.refresh();
        })
        .catch(() => null);
    const tick = setInterval(() => setElapsed(Math.round((Date.now() - started.current) / 1000)), 1000);
    const poll = async () => {
      const res = await fetch(`/api/ai/visual?id=${analysisId}`, { cache: "no-store" }).catch(() => null);
      const j = (await res?.json().catch(() => null)) as Job | null;
      if (!live || !j) return;
      statusRef.current = j.status;
      setJob(j);
      if (j.status === "completed") router.refresh();
    };
    void poll();
    // Cada 3 s mientras la pantalla está visible; en segundo plano (móvil bloqueado u otra app) no
    // se consulta, y al volver se consulta al momento: progreso real sin esperar ni gastar datos
    const iv = setInterval(() => {
      if (statusRef.current !== "failed" && document.visibilityState === "visible") void poll();
    }, 3000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && statusRef.current !== "failed" && statusRef.current !== "completed") void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      clearInterval(iv);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisId]);

  const retry = async () => {
    setBusy(true);
    const res = await fetch("/api/ai/visual", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ analysisId }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as Job | null;
    if (j) {
      statusRef.current = j.status;
      setJob(j);
    }
    started.current = Date.now();
    setBusy(false);
  };

  const step = stepOf(job);
  const failed = job.status === "failed";
  const canRetry = failed && job.attempts < 3;
  return (
    <Card data-testid="analysis-progress">
      <h1 className="text-2xl font-black text-petrol">{stroke || t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{failed ? t("failedTitle") : t("subtitle")}</p>
      <ol className="mt-4 space-y-2">
        {STEPS.map((s, i) => {
          const done = i < step;
          const now = i === step && !failed;
          return (
            <li key={s} className="flex items-center gap-3 text-sm" aria-current={now ? "step" : undefined}>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-brand text-brand-ink" : now ? "animate-pulse bg-petrol text-white" : failed && i === step ? "bg-red-600 text-white" : "bg-mist text-muted"}`}
                aria-hidden="true"
              >
                {done ? "✓" : failed && i === step ? "!" : i + 1}
              </span>
              <span className={done ? "text-muted" : now ? "font-semibold" : ""}>{t(`steps.${s}`)}</span>
            </li>
          );
        })}
      </ol>
      {!failed ? (
        <p className="mt-4 text-sm" aria-live="polite">
          {job.stage === "recovering" || job.stage === "save_retry" ? t("recovering") : null} {t("elapsed", { s: elapsed })} {elapsed > 60 && step < 5 ? t("slow") : ""}
        </p>
      ) : (
        <div className="mt-4 space-y-2" role="alert">
          <p className="text-sm text-red-700">{t(`errors.${knownError(job.errorCode)}`)}</p>
          {job.errorCode === "save_failed" ? <p className="text-sm">{t("paidSafe")}</p> : null}
          {canRetry || job.errorCode === "save_failed" ? (
            <button type="button" className={buttonClass.primary} onClick={retry} disabled={busy}>
              {busy ? t("retrying") : t("retry")}
            </button>
          ) : (
            <p className="text-sm text-muted">{t("noMoreRetries")}</p>
          )}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">{t("canLeave")}</p>
      <Link href="/vision" className={`${buttonClass.secondary} mt-3`}>
        {t("backHistory")}
      </Link>
    </Card>
  );
}

const KNOWN = ["budget", "timeout", "rate_limited", "auth", "no_frames", "save_failed", "not_configured", "invalid_json"] as const;
function knownError(code: string | null): string {
  if (!code) return "generic";
  if ((KNOWN as readonly string[]).includes(code)) return code;
  if (code.startsWith("incomplete")) return "incomplete";
  if (code.startsWith("openai_5") || code.startsWith("http_5") || code === "server_error") return "server";
  return "generic";
}

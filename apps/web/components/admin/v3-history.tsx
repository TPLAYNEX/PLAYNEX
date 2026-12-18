"use client";

import type { V3History as HistoryData } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass, Card } from "@/components/ui";

type Auth = { createdAt: string; validUntil: string; usedAt: string | null; maxUsd: number; state: "used" | "valid" | "expired" };
type Data = (HistoryData & { authorizations: Auth[] }) | { error: string };
const usd = (x: number) => `${x.toFixed(4)} USD`;
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "—");

/** Historial y saldo del análisis (solo lectura, gratis). Sin imágenes ni textos del modelo. */
export function V3History({ analysisId }: { analysisId: string }) {
  const t = useTranslations("AdminV3.history");
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    const r = await fetch(`/api/admin/lab/v3-history?analysisId=${encodeURIComponent(analysisId)}`, { cache: "no-store" });
    setData((await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as Data);
    setBusy(false);
  }

  return (
    <Card className="space-y-3 p-4 text-sm sm:p-6 [overflow-wrap:anywhere]" data-testid="v3-history">
      <h3 className="text-base font-bold">{t("title")}</h3>
      <p className="text-xs text-muted">{t("intro")}</p>
      <button type="button" className={`${buttonClass.secondary} min-h-11 w-full sm:w-auto`} onClick={load} disabled={busy} data-testid="v3-history-btn">
        {busy ? t("loading") : t("load")}
      </button>
      {data && "error" in data && <p className="font-semibold text-red-500">{t("error", { code: data.error })}</p>}
      {data && !("error" in data) && (
        <div className="space-y-3" data-testid="v3-history-data">
          <div className="rounded-xl border border-brand/30 p-3" data-testid="v3-history-balance">
            <p className="font-semibold">{t("balance")}</p>
            <p>{t("stroke", { spent: usd(data.stroke.spentUsd), cap: usd(data.stroke.capUsd), left: usd(data.stroke.remainingUsd) })}</p>
            <p>{t("joint", { spent: usd(data.joint.spentUsd), cap: usd(data.joint.capUsd), left: usd(data.joint.remainingUsd) })}</p>
            <p className="font-semibold">{t("next", { max: usd(data.nextRunMaxUsd), cap: usd(data.perRunCapUsd) })}</p>
            <p className="text-xs text-muted">{t("prudent")}</p>
          </div>

          <div>
            <p className="font-semibold">{t("authorizations")}</p>
            {data.authorizations.length === 0 ? (
              <p className="text-muted">{t("none")}</p>
            ) : (
              <ul className="space-y-1">
                {data.authorizations.map((a) => (
                  <li key={a.createdAt} className="text-xs">
                    {when(a.createdAt)} · {t(`auth.${a.state}`)} · {t("max", { max: a.maxUsd.toFixed(3) })}
                    {a.usedAt ? ` · ${t("usedAt", { at: when(a.usedAt) })}` : ` · ${t("until", { at: when(a.validUntil) })}`}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="font-semibold">{t("runs")}</p>
            {data.runs.length === 0 && <p className="text-muted">{t("noRuns")}</p>}
            <ul className="space-y-2">
              {data.runs.map((r) => (
                <li key={r.id ?? r.createdAt ?? ""} className="rounded-lg border border-brand/20 p-2 text-xs" data-testid="v3-history-run" data-state={r.state}>
                  <p className="font-semibold">
                    {when(r.createdAt)} · {t(`state.${r.state}`)}
                  </p>
                  <p>{t("costs", { cost: usd(r.costUsd), reserved: usd(r.reservedUsd), counted: usd(r.countedUsd) })}</p>
                  {r.oldCostModel && <p className="text-muted">{t("oldModel")}</p>}
                  {r.score ? (
                    <p>{t("score", { score: r.score.score100 ?? "—", status: r.score.status, band: r.score.band })}{r.score.range ? ` · ${t("range", { min: r.score.range.min, max: r.score.range.max })}` : ""}</p>
                  ) : (
                    <p className="text-muted">{t("noScore")}</p>
                  )}
                  {r.sections.length > 0 && (
                    <ul className="mt-1 grid grid-cols-1 gap-x-3 sm:grid-cols-2">
                      {r.sections.map((s) => (
                        <li key={s.key}>
                          {s.key}: {s.evaluable ? `${s.level ?? "—"} · ${s.points ?? "—"}/${s.max}` : t("notEvaluable")}
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.phases.length > 0 && <p className="text-muted">{t("phases", { list: r.phases.map((p) => `${p.phase} ${p.costUsd.toFixed(4)}`).join(" · ") })}</p>}
                  {r.observationSaved && <p className="text-muted">{t("obsSaved")}</p>}
                  {r.excluded.length > 0 && <p className="text-muted">{t("excluded", { list: r.excluded.join(", ") })}</p>}
                  {r.note && <p className="text-amber-500">{r.note}</p>}
                  <div className="mt-1 rounded border border-brand/20 p-1" data-testid="v3-history-recalc">
                    <p className="font-semibold">{t("recalc.title")}</p>
                    {r.recalc.available ? (
                      <>
                        <p>{t("recalc.global", { original: r.recalc.global.original ?? "—", recalculated: r.recalc.global.recalculated ?? "—", status: r.recalc.global.status })}</p>
                        {r.recalc.rubricNote && <p className="text-muted">{r.recalc.rubricNote}</p>}
                        <ul>
                          {r.recalc.sections.map((s) => (
                            <li key={s.key}>
                              {s.key}: {s.original.level ?? "—"} → {s.recalculated.level ?? "—"}
                              {s.reasons.length > 0 && <span className="text-muted"> · {s.reasons.join(" | ")}</span>}
                            </li>
                          ))}
                        </ul>
                        <p className="text-muted">{t("recalc.note", { rules: r.recalc.rules })}</p>
                      </>
                    ) : (
                      <p className="text-muted">{r.recalc.reason}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}

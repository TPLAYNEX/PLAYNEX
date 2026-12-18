"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass, Card } from "@/components/ui";
import { V3Crops } from "./v3-crops";
import { V3History } from "./v3-history";

type Option = { id: string; label: string };
type Check = {
  dataReady?: boolean;
  dataIssues?: string[];
  paidExecution?: string;
  paidIssues?: string[];
  model?: string;
  stroke?: string;
  hand?: string;
  sheets?: { role: string; w: number; h: number; cellSeenH: number }[];
  quality?: number;
  missing?: string[];
  capUsd?: number;
  estimate?: { worstUsd?: number; expectedUsd?: number; blocked?: string };
  error?: string;
};
type Sim = { notice?: string; error?: string; result?: { status: string; reason?: string; detail?: string; costUsd?: number; score?: { status: string; score100: number | null } | null } };

// Táctil en móvil sin tocar los botones globales del resto de la web
const tap = "min-h-11 w-full sm:w-auto";

/** Comprobación gratuita (sin IA) y simulación (sin IA) para administración. Sin botón de pago. */
export function V3Check({ options, superAdmin }: { options: Option[]; superAdmin: boolean }) {
  const t = useTranslations("AdminV3");
  const [id, setId] = useState(options[0]?.id ?? "");
  const [busy, setBusy] = useState<"check" | "sim" | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [sim, setSim] = useState<Sim | null>(null);

  async function post<T>(url: string, body: Record<string, unknown>): Promise<T> {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as T;
  }
  async function runCheck() {
    setBusy("check");
    setSim(null);
    setCheck(await post<Check>("/api/admin/lab/v3-run", { action: "check", analysisId: id.trim() }));
    setBusy(null);
  }
  async function runSim() {
    setBusy("sim");
    setSim(await post<Sim>("/api/admin/lab/v3-sim", { analysisId: id.trim() }));
    setBusy(null);
  }

  return (
    <div className="space-y-4" data-testid="v3-check">
      <Card className="space-y-3 p-4 sm:p-6">
        <label className="block text-sm font-semibold" htmlFor="v3-analysis">
          {t("analysis")}
        </label>
        {options.length > 0 && (
          <select id="v3-analysis-list" className="min-h-11 w-full rounded-xl border border-brand/30 bg-surface px-3 text-sm" value={options.some((o) => o.id === id) ? id : ""} onChange={(e) => setId(e.target.value)} aria-label={t("pick")}>
            <option value="">{t("pick")}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        <input id="v3-analysis" className="min-h-11 w-full rounded-xl border border-brand/30 bg-surface px-3 font-mono text-xs [overflow-wrap:anywhere]" value={id} onChange={(e) => setId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" autoComplete="off" spellCheck={false} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" className={`${buttonClass.primary} ${tap}`} onClick={runCheck} disabled={!id.trim() || busy !== null} data-testid="v3-check-btn">
            {busy === "check" ? t("working") : t("check")}
          </button>
          <button type="button" className={`${buttonClass.secondary} ${tap}`} onClick={runSim} disabled={!id.trim() || busy !== null} data-testid="v3-sim-btn">
            {busy === "sim" ? t("working") : t("simulate")}
          </button>
        </div>
        <p className="text-xs text-muted" data-testid="v3-paid-off">
          {t("paidOff")}
        </p>
      </Card>

      {check && (
        <Card className="space-y-2 p-4 text-sm sm:p-6 [overflow-wrap:anywhere]" data-testid="v3-check-result">
          {check.error ? (
            <p className="font-semibold text-red-500">{t(`errors.${check.error === "not_found" || check.error === "invalid" ? check.error : "other"}`)}</p>
          ) : (
            <>
              <p className="font-bold">{check.dataReady ? t("dataOk") : t("dataNotOk")}</p>
              {!!check.dataIssues?.length && (
                <ul className="list-disc pl-5 text-muted">
                  {check.dataIssues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              )}
              <p>
                {t("stroke")}: {check.stroke} · {check.hand === "left" ? t("left") : t("right")}
              </p>
              <p>
                {t("sheets", { n: check.sheets?.length ?? 0 })}
                {check.sheets?.[0] ? ` · ${t("cell", { px: check.sheets[0].cellSeenH })}` : ""} · Q {check.quality}
              </p>
              {check.missing?.map((m) => (
                <p key={m} className="text-muted">
                  {t("missing")}: {m}
                </p>
              ))}
              {check.estimate?.worstUsd !== undefined && (
                <p className="text-muted">{t("estimate", { worst: check.estimate.worstUsd.toFixed(3), expected: (check.estimate.expectedUsd ?? 0).toFixed(3), cap: (check.capUsd ?? 0).toFixed(3) })}</p>
              )}
              <p className="text-muted">{t("paidState")}</p>
            </>
          )}
        </Card>
      )}

      {superAdmin && /^[0-9a-f-]{36}$/i.test(id.trim()) && <V3History key={`h-${id.trim()}`} analysisId={id.trim()} />}
      {superAdmin && /^[0-9a-f-]{36}$/i.test(id.trim()) && <V3Crops key={id.trim()} analysisId={id.trim()} />}

      {sim && (
        <Card className="space-y-2 p-4 text-sm sm:p-6 [overflow-wrap:anywhere]" data-testid="v3-sim-result">
          {sim.error ? (
            <p className="font-semibold text-red-500">{t(`errors.${sim.error === "not_found" || sim.error === "invalid" ? sim.error : "other"}`)}</p>
          ) : (
            <>
              <p className="font-bold uppercase text-amber-500">{t("simNotice")}</p>
              <p>
                {t("simStatus")}: {sim.result?.status}
                {sim.result?.reason ? ` (${sim.result.reason})` : ""}
              </p>
              {sim.result?.score && (
                <p>
                  {t("simScore")}: {sim.result.score.score100 ?? "—"} · {sim.result.score.status}
                </p>
              )}
              {sim.result?.detail && <p className="text-muted">{sim.result.detail}</p>}
            </>
          )}
        </Card>
      )}
    </div>
  );
}

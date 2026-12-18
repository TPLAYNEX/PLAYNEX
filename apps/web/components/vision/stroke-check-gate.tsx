"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import { AnalysisCorrection } from "./analysis-correction";

type Identity = {
  selectedName: string;
  selectedSide: "forehand" | "backhand" | null;
  handIndicated: "right" | "left" | null;
  handSeen: "right" | "left" | null;
  seenStroke: string | null;
  seenSide: "forehand" | "backhand" | null;
  bodySideSelected: "right" | "left" | null;
  bodySideSeen: "right" | "left" | null;
  profile: string | null;
  issues: string[];
};

/**
 * Si el golpe SELECCIONADO no coincide con lo que se VE en el vídeo, se avisa ANTES de enseñar la
 * evaluación (que se hizo con el perfil del golpe seleccionado). La selección no se cambia nunca:
 * el jugador decide si la ve igualmente o repite el análisis eligiendo el golpe correcto.
 */
export function StrokeCheckGate({ id, correction, children }: { id: Identity; correction: { analysisId: string; strokes: { code: string; name: string }[]; suggestedStroke: string | null; current: { stroke: string; laterality: "right" | "left" | null; perspectiveDeg: number | null } } | null; children: ReactNode }) {
  const t = useTranslations("Vision.strokeCheck");
  const [open, setOpen] = useState(false);
  const hand = (h: "right" | "left" | null) => (h ? t(`hand.${h}`) : t("unknown"));
  const side = (s: "forehand" | "backhand" | null) => (s ? t(`side.${s}`) : t("unknown"));
  if (open) return <>{children}</>;
  return (
    <div className="space-y-3 rounded-3xl border-2 border-amber-400 bg-amber-50 p-5 text-amber-950" role="alert" data-testid="stroke-check-gate">
      <h2 className="text-lg font-black">{t("title")}</h2>
      <p className="text-sm">{t("text")}</p>
      <dl className="grid grid-cols-1 gap-x-3 gap-y-1 text-sm [overflow-wrap:anywhere] sm:grid-cols-[auto_1fr]">
        <dt className="font-semibold">{t("selected")}</dt>
        <dd>
          {id.selectedName} · {side(id.selectedSide)}
          {id.bodySideSelected ? ` · ${t("body", { b: hand(id.bodySideSelected) })}` : ""}
        </dd>
        <dt className="font-semibold">{t("seen")}</dt>
        <dd>
          {id.seenStroke ?? t("notStated")} · {side(id.seenSide)}
          {id.bodySideSeen ? ` · ${t("body", { b: hand(id.bodySideSeen) })}` : ""}
        </dd>
        <dt className="font-semibold">{t("dominant")}</dt>
        <dd>{t("handLine", { indicated: hand(id.handIndicated), seen: hand(id.handSeen) })}</dd>
        <dt className="font-semibold">{t("profile")}</dt>
        <dd>{id.profile ?? t("unknown")}</dd>
      </dl>
      <ul className="list-disc pl-5 text-sm">
        {id.issues.map((x) => (
          <li key={x}>{t(`issue.${x}` as "issue.stroke_incompatible")}</li>
        ))}
      </ul>
      <p className="text-xs">{t("notChanged")}</p>
      {correction ? <AnalysisCorrection {...correction} open /> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.secondary} onClick={() => setOpen(true)} data-testid="stroke-check-continue">
          {t("continue")}
        </button>
      </div>
    </div>
  );
}

"use client";

import type { GuidePosition, GuideStep } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { saveCoachStrokeGuide } from "@/app/actions/vision";
import { FormMessage } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Input, Select } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

const MEASURES = [
  "",
  "contact_knee_flexion",
  "contact_elbow_angle",
  "contact_height",
  "contact_trunk_lean",
  "contact_lateral",
  "swing_preparation_s",
  "swing_speed",
  "swing_amplitude",
  "swing_follow",
  "swing_transfer",
  // El golpe completo: antes, durante y después
  "pre_step",
  "pre_split_step",
  "pre_feet_set_s",
  "pre_knee_load",
  "contact_stance",
  "contact_balance",
  "post_balance",
  "post_recovery",
  "post_ready_s",
] as const;

/**
 * Editor de un golpe para la metodología del entrenador: añadir, corregir, quitar u ordenar
 * los pasos para ejecutar el golpe y los puntos de la posición biomecánica.
 */
export function CoachStrokeEditor({
  stroke,
  steps: initialSteps,
  positions: initialPositions,
  objective: initialObjective,
}: {
  stroke: string;
  steps: GuideStep[];
  positions: GuidePosition[];
  objective: string;
}) {
  const t = useTranslations("Vision.coach");
  const tm = useTranslations("Vision.metrics");
  const [state, action] = useActionState(saveCoachStrokeGuide, initialFormState);
  const [steps, setSteps] = useState<GuideStep[]>(initialSteps);
  const [objective, setObjective] = useState(initialObjective);
  // Mínimo y máximo se editan como texto (para poder escribir «-0,5» sin que se borre)
  type Row = GuidePosition & { minS: string; maxS: string };
  const [positions, setPositions] = useState<Row[]>(initialPositions.map((p) => ({ ...p, minS: p.min?.toString() ?? "", maxS: p.max?.toString() ?? "" })));
  const id = `ce-${stroke}`;

  const setStep = (i: number, patch: Partial<GuideStep>) => setSteps((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const setPos = (i: number, patch: Partial<Row>) => setPositions((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const move = <T,>(xs: T[], i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= xs.length) return xs;
    const out = [...xs];
    [out[i], out[j]] = [out[j]!, out[i]!];
    return out;
  };
  const num = (v: string) => {
    const n = Number(v.trim().replace(",", "."));
    return v.trim() === "" || !Number.isFinite(n) ? undefined : n;
  };
  const small = "rounded-lg bg-mist px-2 py-1 text-xs font-semibold hover:bg-mist/70";

  return (
    <form action={action} className="space-y-4">
      <FormMessage state={state} />
      <input type="hidden" name="stroke" value={stroke} />
      <input
        type="hidden"
        name="steps"
        value={JSON.stringify(
          steps.filter((s) => s.title.trim()).map((s) => ({ title: s.title.trim(), detail: s.detail.trim(), ...(s.joints?.trim() ? { joints: s.joints.trim() } : {}) })),
        )}
      />
      <input type="hidden" name="objective" value={objective} />
      <div>
        <label htmlFor={`${id}-obj`} className="font-semibold">
          {t("objective")}
        </label>
        <textarea
          id={`${id}-obj`}
          value={objective}
          maxLength={1500}
          rows={3}
          onChange={(e) => setObjective(e.target.value)}
          placeholder={t("objectivePh")}
          className="mt-1 block w-full rounded-xl border border-ink/15 bg-surface px-3 py-2 text-sm outline-none focus:border-ink focus:ring-2 focus:ring-brand"
        />
      </div>
      <input
        type="hidden"
        name="positions"
        value={JSON.stringify(
          positions
            .filter((p) => p.cue.trim())
            .map(({ minS, maxS, ...p }) => ({
              ...p,
              phase: p.phase.trim() || t("impact"),
              cue: p.cue.trim(),
              metric: p.metric || undefined,
              improve: p.improve?.trim() || undefined,
              min: p.metric ? num(minS) : undefined,
              max: p.metric ? num(maxS) : undefined,
            })),
        )}
      />

      <fieldset className="space-y-2">
        <legend className="font-semibold">{t("stepsTitle")}</legend>
        {steps.map((s, i) => (
          <div key={i} className="space-y-1 rounded-xl border border-ink/10 p-2">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-black text-brand-ink">{i + 1}</span>
              <Input aria-label={t("stepTitle", { n: i + 1 })} value={s.title} maxLength={80} onChange={(e) => setStep(i, { title: e.target.value })} placeholder={t("stepTitlePh")} />
            </div>
            <Input aria-label={t("stepDetail", { n: i + 1 })} value={s.detail} maxLength={400} onChange={(e) => setStep(i, { detail: e.target.value })} placeholder={t("stepDetailPh")} />
            <Input aria-label={t("stepJoints", { n: i + 1 })} value={s.joints ?? ""} maxLength={400} onChange={(e) => setStep(i, { joints: e.target.value })} placeholder={t("stepJointsPh")} />
            <div className="flex gap-1">
              <button type="button" className={small} onClick={() => setSteps((xs) => move(xs, i, -1))} aria-label={t("up")}>↑</button>
              <button type="button" className={small} onClick={() => setSteps((xs) => move(xs, i, 1))} aria-label={t("down")}>↓</button>
              <button type="button" className={`${small} text-red-700`} onClick={() => setSteps((xs) => xs.filter((_, k) => k !== i))}>
                {t("remove")}
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={small} onClick={() => setSteps((xs) => [...xs, { title: "", detail: "" }])} id={`${id}-add-step`}>
          + {t("addStep")}
        </button>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="font-semibold">{t("positionsTitle")}</legend>
        <p className="text-xs text-muted">{t("positionsHelp")}</p>
        {positions.map((p, i) => (
          <div key={i} className="space-y-1 rounded-xl border border-ink/10 p-2">
            <div className="grid gap-1 sm:grid-cols-3">
              <Input aria-label={t("phase")} value={p.phase} maxLength={40} onChange={(e) => setPos(i, { phase: e.target.value })} placeholder={t("phasePh")} />
              <div className="sm:col-span-2">
                <Input aria-label={t("cue")} value={p.cue} maxLength={200} onChange={(e) => setPos(i, { cue: e.target.value })} placeholder={t("cuePh")} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1">
              <Select aria-label={t("measure")} value={p.metric ?? ""} onChange={(e) => setPos(i, { metric: e.target.value || undefined })}>
                {MEASURES.map((m) => (
                  <option key={m} value={m}>
                    {m ? tm(`${m}.name` as "contact_height.name") : t("noMeasure")}
                  </option>
                ))}
              </Select>
              <Input aria-label={t("min")} inputMode="decimal" disabled={!p.metric} value={p.minS} onChange={(e) => setPos(i, { minS: e.target.value })} placeholder={t("min")} />
              <Input aria-label={t("max")} inputMode="decimal" disabled={!p.metric} value={p.maxS} onChange={(e) => setPos(i, { maxS: e.target.value })} placeholder={t("max")} />
            </div>
            <textarea
              aria-label={t("improve")}
              value={p.improve ?? ""}
              maxLength={1500}
              rows={2}
              onChange={(e) => setPos(i, { improve: e.target.value })}
              placeholder={t("improvePh")}
              className="block w-full rounded-xl border border-ink/15 bg-surface px-3 py-2 text-sm outline-none focus:border-ink focus:ring-2 focus:ring-brand"
            />
            <div className="flex gap-1">
              <button type="button" className={small} onClick={() => setPositions((xs) => move(xs, i, -1))} aria-label={t("up")}>↑</button>
              <button type="button" className={small} onClick={() => setPositions((xs) => move(xs, i, 1))} aria-label={t("down")}>↓</button>
              <button type="button" className={`${small} text-red-700`} onClick={() => setPositions((xs) => xs.filter((_, k) => k !== i))}>
                {t("remove")}
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={small} onClick={() => setPositions((xs) => [...xs, { phase: t("impact"), cue: "", minS: "", maxS: "" }])}>
          + {t("addPosition")}
        </button>
      </fieldset>

      <SubmitButton>{t("saveStroke")}</SubmitButton>
    </form>
  );
}

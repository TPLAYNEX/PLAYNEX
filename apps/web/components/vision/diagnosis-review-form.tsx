"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { saveDiagnosisReview, verifyTrainingLabel } from "@/app/actions/validation";
import { FormMessage } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { initialFormState } from "@/lib/forms";

/** Confirmar, rechazar o modificar un diagnóstico (dato de validación del entrenador). */
export function DiagnosisReviewForm(props: { analysisId: string; playerId: string; itemKey: string; itemLabel: string; current?: { verdict: string; modified: string | null; comment: string | null } | null }) {
  const t = useTranslations("Vision.validate");
  const [state, action] = useActionState(saveDiagnosisReview, initialFormState);
  const [verdict, setVerdict] = useState(props.current?.verdict ?? "confirm");
  return (
    <form action={action} className="mt-2 space-y-2 rounded-xl border border-ink/10 p-2 text-xs" data-testid={`review-${props.itemKey}`}>
      <FormMessage state={state} />
      <input type="hidden" name="analysisId" value={props.analysisId} />
      <input type="hidden" name="playerId" value={props.playerId} />
      <input type="hidden" name="itemKey" value={props.itemKey} />
      <input type="hidden" name="itemLabel" value={props.itemLabel} />
      <div className="flex flex-wrap gap-3">
        {(["confirm", "reject", "modify"] as const).map((v) => (
          <label key={v} className="flex items-center gap-1">
            <input type="radio" name="verdict" value={v} checked={verdict === v} onChange={() => setVerdict(v)} />
            {t(`verdict.${v}`)}
          </label>
        ))}
      </div>
      {verdict === "modify" ? <textarea name="modified" defaultValue={props.current?.modified ?? ""} placeholder={t("modifiedPh")} className="w-full rounded-lg border border-ink/15 p-2" rows={2} required /> : null}
      <textarea name="comment" defaultValue={props.current?.comment ?? ""} placeholder={t("commentPh")} className="w-full rounded-lg border border-ink/15 p-2" rows={2} />
      <SubmitButton variant="secondary">{t("save")}</SubmitButton>
    </form>
  );
}

/** Etiqueta VERIFICADA por un entrenador o el equipo (aparte de la que eligió el usuario). */
export function VerifyStrokeForm({ videoId, strokes, current }: { videoId: string; strokes: string[]; current: string }) {
  const t = useTranslations("Vision.validate");
  const [state, action] = useActionState(verifyTrainingLabel, initialFormState);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2 text-sm" data-testid="verify-label">
      <FormMessage state={state} />
      <input type="hidden" name="videoId" value={videoId} />
      <select name="stroke" defaultValue={current} className="rounded-lg border border-ink/15 p-1.5">
        {strokes.map((s) => (
          <option key={s} value={s}>
            {s.replace(/_/g, " ")}
          </option>
        ))}
      </select>
      <input name="note" placeholder={t("commentPh")} className="rounded-lg border border-ink/15 p-1.5" maxLength={1000} />
      <SubmitButton variant="secondary">{t("verify")}</SubmitButton>
    </form>
  );
}

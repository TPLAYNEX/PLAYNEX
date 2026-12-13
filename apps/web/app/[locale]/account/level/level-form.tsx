"use client";

import { LEVEL_QUESTIONS } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { saveInitialLevel } from "@/app/actions/account";
import { FormMessage } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { cn } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export function LevelForm() {
  const t = useTranslations("Level");
  const [state, action] = useActionState(saveInitialLevel, initialFormState);

  return (
    <form action={action} className="space-y-8">
      <FormMessage state={state} />
      {LEVEL_QUESTIONS.map((question) => {
        const missing = state.fields?.includes(question.id);
        return (
          <fieldset key={question.id} className={cn("space-y-3", missing && "rounded-xl ring-2 ring-red-400 p-3")}>
            <legend className="font-bold">{t(`q.${question.id}.title`)}</legend>
            {question.options.map((option) => (
              <label
                key={option.id}
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-ink/10 bg-surface p-3 has-checked:border-ink has-checked:bg-brand/20"
              >
                <input type="radio" name={question.id} value={option.id} required />
                <span>{t(`q.${question.id}.${option.id}`)}</span>
              </label>
            ))}
            {missing ? <p className="text-sm text-red-600">{t("missing")}</p> : null}
          </fieldset>
        );
      })}
      <SubmitButton className="w-full" pendingText={t("calculating")}>
        {t("submit")}
      </SubmitButton>
    </form>
  );
}

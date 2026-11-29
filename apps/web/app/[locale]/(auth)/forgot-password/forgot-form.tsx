"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { requestPasswordReset } from "@/app/actions/auth";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export function ForgotForm() {
  const t = useTranslations("Forgot");
  const [state, action] = useActionState(requestPasswordReset, initialFormState);
  const fieldError = useFieldError(state);

  if (state.success) return <FormMessage state={state} />;

  return (
    <form action={action} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <Field label={t("email")} htmlFor="email" error={fieldError("email")}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} />
      </Field>
      <SubmitButton className="w-full">{t("submit")}</SubmitButton>
    </form>
  );
}

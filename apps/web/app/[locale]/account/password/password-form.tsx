"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { updatePassword } from "@/app/actions/auth";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export function PasswordForm() {
  const t = useTranslations("Password");
  const [state, action] = useActionState(updatePassword, initialFormState);
  const fieldError = useFieldError(state);

  return (
    <form action={action} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <Field label={t("new")} htmlFor="password" error={fieldError("password")} hint={t("hint")}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Field label={t("confirm")} htmlFor="confirm" error={fieldError("confirm")}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </Field>
      <SubmitButton className="w-full">{t("submit")}</SubmitButton>
    </form>
  );
}

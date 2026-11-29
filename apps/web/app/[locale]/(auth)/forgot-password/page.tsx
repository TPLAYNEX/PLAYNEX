"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { requestPasswordReset } from "@/app/actions/auth";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, PageShell } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export default function ForgotPasswordPage() {
  const t = useTranslations("Forgot");
  const [state, action] = useActionState(requestPasswordReset, initialFormState);
  const fieldError = useFieldError(state);

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")}>
      {state.success ? (
        <FormMessage state={state} />
      ) : (
        <form action={action} className="space-y-5" noValidate>
          <FormMessage state={state} />
          <Field label={t("email")} htmlFor="email" error={fieldError("email")}>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <SubmitButton className="w-full">{t("submit")}</SubmitButton>
        </form>
      )}
    </PageShell>
  );
}

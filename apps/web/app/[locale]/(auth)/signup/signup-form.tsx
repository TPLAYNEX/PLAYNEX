"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { signup } from "@/app/actions/auth";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { initialFormState } from "@/lib/forms";

function isUnder14(birthDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false;
  const birth = new Date(`${birthDate}T00:00:00Z`);
  const limit = new Date();
  limit.setUTCFullYear(limit.getUTCFullYear() - 14);
  return birth > limit;
}

export function SignupForm() {
  const t = useTranslations("Signup");
  const [state, action] = useActionState(signup, initialFormState);
  const fieldError = useFieldError(state);
  const v = state.values ?? {};
  const [birthDate, setBirthDate] = useState("");

  if (state.success) return <FormMessage state={state} />;

  return (
    <form action={action} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t("firstName")} htmlFor="firstName" error={fieldError("firstName")}>
          <Input id="firstName" name="firstName" autoComplete="given-name" required defaultValue={v.firstName} />
        </Field>
        <Field label={t("lastName")} htmlFor="lastName" error={fieldError("lastName")}>
          <Input id="lastName" name="lastName" autoComplete="family-name" required defaultValue={v.lastName} />
        </Field>
      </div>
      <Field label={t("username")} htmlFor="username" error={fieldError("username")} hint={t("usernameHint")}>
        <Input id="username" name="username" autoComplete="username" autoCapitalize="none" placeholder="@usuario" defaultValue={v.username} />
      </Field>
      <Field label={t("email")} htmlFor="email" error={fieldError("email")}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={v.email} />
      </Field>
      <Field label={t("password")} htmlFor="password" error={fieldError("password")} hint={t("passwordHint")}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Field label={t("birthDate")} htmlFor="birthDate" error={fieldError("birthDate")}>
        <Input
          id="birthDate"
          name="birthDate"
          type="date"
          required
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
        />
      </Field>

      <fieldset className="space-y-3 text-sm">
        <label className="flex gap-3">
          <input type="checkbox" name="acceptTerms" className="mt-1" defaultChecked={v.acceptTerms === "on"} />
          <span>
            {t.rich("acceptTerms", {
              link: (chunks) => (
                <Link href="/legal/terms" className="underline" target="_blank">
                  {chunks}
                </Link>
              ),
            })}
          </span>
        </label>
        {fieldError("acceptTerms") ? <p className="text-red-600">{fieldError("acceptTerms")}</p> : null}
        <label className="flex gap-3">
          <input type="checkbox" name="acceptPrivacy" className="mt-1" defaultChecked={v.acceptPrivacy === "on"} />
          <span>
            {t.rich("acceptPrivacy", {
              link: (chunks) => (
                <Link href="/legal/privacy" className="underline" target="_blank">
                  {chunks}
                </Link>
              ),
            })}
          </span>
        </label>
        {fieldError("acceptPrivacy") ? <p className="text-red-600">{fieldError("acceptPrivacy")}</p> : null}
        <label className="flex gap-3">
          <input type="checkbox" name="marketing" className="mt-1" defaultChecked={v.marketing === "on"} />
          <span>{t("marketing")}</span>
        </label>
        {isUnder14(birthDate) ? (
          <>
            <label className="flex gap-3 rounded-xl bg-amber-50 p-3">
              <input type="checkbox" name="guardianConsent" className="mt-1" defaultChecked={v.guardianConsent === "on"} />
              <span>{t("guardianConsent")}</span>
            </label>
            {fieldError("guardianConsent") ? (
              <p className="text-red-600">{fieldError("guardianConsent")}</p>
            ) : null}
          </>
        ) : null}
      </fieldset>

      <SubmitButton className="w-full" pendingText={t("submitting")}>
        {t("submit")}
      </SubmitButton>
    </form>
  );
}

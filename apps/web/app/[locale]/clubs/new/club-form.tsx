"use client";

import { COUNTRIES } from "@playnex/core";
import { slugify } from "@playnex/validation";
import { useTranslations } from "next-intl";
import { useActionState, useMemo, useState } from "react";
import { registerClub } from "@/app/actions/clubs";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export function ClubForm({ locale }: { locale: string }) {
  const t = useTranslations("Club");
  const [state, action] = useActionState(registerClub, initialFormState);
  const fieldError = useFieldError(state);
  const v = state.values ?? {};
  const [slug, setSlug] = useState(v.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(false);

  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    return COUNTRIES.map((c) => ({ code: c.code, name: names.of(c.code) ?? c.code })).sort((a, b) =>
      a.name.localeCompare(b.name, locale),
    );
  }, [locale]);

  return (
    <form action={action} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <Field label={t("name")} htmlFor="name" error={fieldError("name")}>
        <Input
          id="name"
          name="name"
          required
          defaultValue={v.name}
          onChange={(e) => {
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
      </Field>
      <Field label={t("slugOptional")} htmlFor="slug" error={fieldError("slug")} hint={t("slugHint", { slug: slug || "mi-club" })}>
        <Input
          id="slug"
          name="slug"
          value={slug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(slugify(e.target.value));
          }}
        />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t("country")} htmlFor="countryCode" error={fieldError("countryCode")}>
          <Select id="countryCode" name="countryCode" defaultValue={v.countryCode ?? "ES"}>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("city")} htmlFor="city" error={fieldError("city")}>
          <Input id="city" name="city" required defaultValue={v.city} />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <Field label={t("address")} htmlFor="addressLine" error={fieldError("addressLine")} hint={t("addressHint")}>
            <Input id="addressLine" name="addressLine" required autoComplete="street-address" defaultValue={v.addressLine} />
          </Field>
        </div>
        <Field label={t("postalCode")} htmlFor="postalCode" error={fieldError("postalCode")}>
          <Input id="postalCode" name="postalCode" autoComplete="postal-code" defaultValue={v.postalCode} />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t("email")} htmlFor="email" error={fieldError("email")}>
          <Input id="email" name="email" type="email" required defaultValue={v.email} />
        </Field>
        <Field label={t("phone")} htmlFor="phone" error={fieldError("phone")}>
          <Input id="phone" name="phone" type="tel" required autoComplete="tel" defaultValue={v.phone} />
        </Field>
      </div>
      <details className="rounded-xl border border-ink/10 bg-surface p-4">
        <summary className="cursor-pointer text-sm font-semibold">{t("billingTitle")}</summary>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <Field label={t("legalName")} htmlFor="legalName" error={fieldError("legalName")}>
            <Input id="legalName" name="legalName" defaultValue={v.legalName} />
          </Field>
          <Field label={t("taxId")} htmlFor="taxId" error={fieldError("taxId")}>
            <Input id="taxId" name="taxId" defaultValue={v.taxId} />
          </Field>
        </div>
      </details>
      <p className="text-sm text-muted">{t("reviewNote")}</p>
      <SubmitButton className="w-full" pendingText={t("submitting")}>
        {t("submit")}
      </SubmitButton>
    </form>
  );
}

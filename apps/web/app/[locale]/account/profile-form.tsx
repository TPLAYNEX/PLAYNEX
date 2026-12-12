"use client";

import { COUNTRIES } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useActionState, useMemo } from "react";
import { updateProfile } from "@/app/actions/account";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export type ProfileValues = {
  username?: string | null;
  display_name?: string | null;
  country_code?: string | null;
  dominant_hand?: string | null;
  preferred_side?: string | null;
  city?: string | null;
  province?: string | null;
  region?: string | null;
};

export function ProfileForm({ initial, locale }: { initial: ProfileValues; locale: string }) {
  const t = useTranslations("Profile");
  const [state, action] = useActionState(updateProfile, initialFormState);
  const fieldError = useFieldError(state);

  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    return COUNTRIES.map((c) => ({ code: c.code, name: names.of(c.code) ?? c.code })).sort((a, b) =>
      a.name.localeCompare(b.name, locale),
    );
  }, [locale]);

  return (
    <form action={action} className="grid gap-5 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("username")} htmlFor="username" error={fieldError("username") ?? fieldError("usernameTaken")} hint={t("usernameHint")}>
        <Input id="username" name="username" autoCapitalize="none" defaultValue={initial.username ?? ""} />
      </Field>
      <Field label={t("displayName")} htmlFor="displayName" error={fieldError("displayName")} hint={t("displayNameHint")}>
        <Input id="displayName" name="displayName" defaultValue={initial.display_name ?? ""} />
      </Field>
      <Field label={t("country")} htmlFor="countryCode" error={fieldError("countryCode")}>
        <Select id="countryCode" name="countryCode" defaultValue={initial.country_code ?? ""}>
          <option value="">—</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("city")} htmlFor="city" error={fieldError("city")}>
        <Input id="city" name="city" autoComplete="address-level2" defaultValue={initial.city ?? ""} />
      </Field>
      <Field label={t("province")} htmlFor="province" error={fieldError("province")}>
        <Input id="province" name="province" defaultValue={initial.province ?? ""} />
      </Field>
      <Field label={t("region")} htmlFor="region" error={fieldError("region")} hint={t("regionHint")}>
        <Input id="region" name="region" autoComplete="address-level1" defaultValue={initial.region ?? ""} />
      </Field>
      <Field label={t("hand")} htmlFor="dominantHand">
        <Select id="dominantHand" name="dominantHand" defaultValue={initial.dominant_hand ?? ""}>
          <option value="">—</option>
          <option value="right">{t("right")}</option>
          <option value="left">{t("left")}</option>
        </Select>
      </Field>
      <Field label={t("side")} htmlFor="preferredSide">
        <Select id="preferredSide" name="preferredSide" defaultValue={initial.preferred_side ?? ""}>
          <option value="">—</option>
          <option value="right">{t("sideRight")}</option>
          <option value="left">{t("sideLeft")}</option>
          <option value="both">{t("sideBoth")}</option>
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>{t("save")}</SubmitButton>
      </div>
    </form>
  );
}

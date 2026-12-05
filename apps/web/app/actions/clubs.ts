"use server";

import { getCountry } from "@playnex/core";
import { clubSignupSchema, fieldsWithErrors } from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { formToObject, keepValues, type FormState } from "@/lib/forms";

export async function registerClub(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };

  const raw = formToObject(formData);
  const values = keepValues(raw);
  const parsed = clubSignupSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values };

  const club = parsed.data;
  const country = getCountry(club.countryCode)!;
  const locale = await getLocale();

  const { data: org, error } = await supabase.from("organizations").insert({
    type: "club",
    name: club.name,
    slug: club.slug,
    country_code: country.code,
    time_zone: country.timeZone,
    currency: country.currency,
    locale,
    email: club.email,
    phone: club.phone ?? null,
    legal_name: club.legalName ?? null,
    tax_id: club.taxId ?? null,
  }).select("id").single();

  if (error) {
    if (error.code === "23505") return { fields: ["slug"], error: "slugTaken", values };
    return { error: "generic", values };
  }

  // Primera sede del club con la ciudad indicada (se completa en el panel).
  await supabase.from("venues").insert({
    organization_id: org!.id,
    name: club.name,
    city: club.city,
    phone: club.phone ?? null,
  });

  revalidatePath("/[locale]/account", "page");
  return redirect({ href: { pathname: `/club/${club.slug}`, query: { created: "1" } }, locale });
}

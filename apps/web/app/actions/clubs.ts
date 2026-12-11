"use server";

import { getCountry } from "@playnex/core";
import { clubSignupSchema, fieldsWithErrors, slugify } from "@playnex/validation";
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

  // Dirección web: la elegida o, si no se pone, la del nombre (con número si ya existe)
  const base = club.slug ?? (slugify(club.name).length >= 3 ? slugify(club.name) : `club-${slugify(club.name) || "padel"}`);
  let slug = base;
  let org: { id: string } | null = null;
  let error: { code?: string } | null = null;
  for (let n = 1; n <= 6; n++) {
    slug = n === 1 ? base : `${base.slice(0, 55)}-${n}`;
    const res = await supabase.from("organizations").insert({
    type: "club",
    name: club.name,
    slug,
    country_code: country.code,
    time_zone: country.timeZone,
    currency: country.currency,
    locale,
    email: club.email,
    phone: club.phone ?? null,
    legal_name: club.legalName ?? null,
    tax_id: club.taxId ?? null,
    }).select("id").single();
    org = res.data;
    error = res.error;
    // Si eligió la dirección y está cogida, se lo decimos; si salió del nombre, probamos con número
    if (!error || error.code !== "23505" || club.slug) break;
  }

  if (error || !org) {
    if (error?.code === "23505") return { fields: ["slug"], error: "slugTaken", values };
    return { error: "generic", values };
  }

  // Primera sede del club con la ciudad indicada (se completa en el panel).
  await supabase.from("venues").insert({
    organization_id: org.id,
    name: club.name,
    address_line: club.addressLine,
    postal_code: club.postalCode ?? null,
    city: club.city,
    phone: club.phone,
  });

  revalidatePath("/[locale]/account", "page");
  return redirect({ href: { pathname: `/club/${slug}`, query: { created: "1" } }, locale });
}

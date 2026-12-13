"use server";

import {
  defaultDisplayName,
  fieldsWithErrors,
  forgotPasswordSchema,
  loginSchema,
  newPasswordSchema,
  safeNextPath,
  signupSchema,
} from "@playnex/validation";
import { headers } from "next/headers";
import { redirect as nextRedirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { siteUrl } from "@/lib/auth";
import { formToObject, keepValues, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const CONSENTS_VERSION = "v1";

export async function signup(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formToObject(formData);
  const values = keepValues(raw);
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values };

  const data = parsed.data;
  const locale = await getLocale();
  const origin = siteUrl((await headers()).get("origin"));

  const consents = ["terms", "privacy"];
  if (data.marketing) consents.push("marketing");
  if (data.guardianConsent) consents.push("guardian");

  const supabase = await createClient();
  const { data: result, error } = await supabase.auth.signUp({
    email: data.email,
    password: data.password,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/${locale}/account/level`,
      data: {
        first_name: data.firstName,
        last_name: data.lastName,
        display_name: defaultDisplayName(data.firstName, data.lastName),
        username: data.username,
        birth_date: data.birthDate,
        locale,
        consents,
        consents_version: CONSENTS_VERSION,
      },
    },
  });

  if (error) {
    if (error.code === "user_already_exists" || error.code === "email_exists") return { error: "emailTaken", values };
    if (error.code === "weak_password") return { fields: ["password"], values };
    if (error.status === 429) return { error: "rateLimited", values };
    return { error: "generic", values };
  }

  // Si la confirmación por email está desactivada, ya hay sesión.
  if (result.session) {
    redirect({ href: "/account/level", locale });
  }
  return { success: "checkEmail" };
}

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formToObject(formData);
  const values = keepValues(raw);
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values };

  const locale = await getLocale();
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    if (error.code === "email_not_confirmed") return { error: "emailNotConfirmed", values };
    if (error.status === 429) return { error: "rateLimited", values };
    return { error: "invalidCredentials", values };
  }

  // `next` ya incluye el idioma: redirección directa.
  nextRedirect(safeNextPath(raw.next, `/${locale}`)); // sin destino: al inicio
}

export async function logout(): Promise<void> {
  const locale = await getLocale();
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect({ href: "/", locale });
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = forgotPasswordSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error) };

  const locale = await getLocale();
  const origin = siteUrl((await headers()).get("origin"));
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/callback?next=/${locale}/account/password`,
  });

  // Mismo mensaje exista o no la cuenta (no revelamos qué emails están registrados).
  return { success: "resetSent" };
}

export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newPasswordSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") return { error: "samePassword" };
    if (error.code === "weak_password") return { fields: ["password"] };
    return { error: "generic" };
  }
  return { success: "passwordUpdated" };
}

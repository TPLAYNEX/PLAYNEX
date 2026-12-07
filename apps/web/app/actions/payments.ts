"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { getPlatformRole, getUser, siteUrl } from "@/lib/auth";
import { createAccountLink, createConnectedAccount, stripeConfigured } from "@/lib/payments/stripe";

/**
 * Conecta la cuenta de Stripe de un club (Stripe Connect).
 * Solo funciona cuando los pagos están activos y configurados (docs/PAGOS.md).
 */
export async function connectStripe(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user || !stripeConfigured()) return;
  const orgId = String(formData.get("organizationId"));
  const { data: enabled } = await supabase.rpc("payments_enabled");
  if (!enabled) return;
  const { data: org } = await supabase
    .from("organizations")
    .select("id, slug, email, country_code, stripe_account_id")
    .eq("id", orgId)
    .maybeSingle();
  if (!org) return;
  // Solo quien gestiona el club (propietario o gerente) o la plataforma
  const [{ data: membership }, platformRole] = await Promise.all([
    supabase.from("organization_members").select("role").eq("organization_id", org.id).eq("user_id", user.id).maybeSingle(),
    getPlatformRole(supabase, user.id),
  ]);
  if (!platformRole && !(membership && ["owner", "manager"].includes(membership.role))) return;

  let account = org.stripe_account_id as string | null;
  if (!account) {
    const created = await createConnectedAccount(org.email, org.country_code);
    account = created.id;
    // La cuenta la guarda el servidor con la clave de servicio (el club no puede escribirla a mano)
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!serviceKey || !url) return;
    const { createClient } = await import("@supabase/supabase-js");
    await createClient(url, serviceKey, { auth: { persistSession: false } })
      .from("organizations")
      .update({ stripe_account_id: account })
      .eq("id", org.id);
  }
  const base = siteUrl((await headers()).get("origin"));
  const locale = await getLocale();
  const link = await createAccountLink(
    account,
    `${base}/${locale}/club/${org.slug}/settings?stripe=retry`,
    `${base}/${locale}/club/${org.slug}/settings?stripe=done`,
  );
  redirect(link.url);
}

/** Activa o desactiva el cobro online del club (la base de datos lo impide si no está todo listo). */
export async function setOnlinePayments(formData: FormData) {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase
    .from("organizations")
    .update({ online_payments_enabled: formData.get("enabled") === "1" })
    .eq("id", String(formData.get("organizationId")));
  revalidatePath("/[locale]/club/[slug]", "layout");
}

"use server";

import { ORGANIZATION_STATUSES, type OrganizationStatus } from "@playnex/core";
import { revalidatePath } from "next/cache";
import { getPlatformRole, getUser } from "@/lib/auth";
import type { FormState } from "@/lib/forms";

/** Verificar o suspender una organización. La base de datos vuelve a comprobar el permiso. */
export async function setOrganizationStatus(formData: FormData): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  if (!(await getPlatformRole(supabase, user.id))) return;

  const id = formData.get("id");
  const status = formData.get("status");
  if (typeof id !== "string" || !ORGANIZATION_STATUSES.includes(status as OrganizationStatus)) return;

  await supabase.from("organizations").update({ status }).eq("id", id);
  revalidatePath("/[locale]/admin", "page");
}

// Herramientas de soporte (la base de datos vuelve a comprobar cada permiso) ----------------


function adminRefresh() {
  revalidatePath("/[locale]/admin", "layout");
}

const adminError = (message?: string): FormState => {
  for (const k of ["not_yourself", "last_super_admin", "invalid_level", "forbidden"]) {
    if (message?.includes(k)) return { error: `admin.${k}` };
  }
  return { error: "generic" };
};

export async function adminSetSuspension(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const { error } = await supabase.rpc("admin_set_suspension", {
    p_user_id: String(formData.get("userId")),
    p_suspend: formData.get("suspend") === "1",
    p_reason: String(formData.get("reason") ?? ""),
  });
  if (error) return adminError(error.message);
  adminRefresh();
  return { success: "saved" };
}

export async function adminSetLevel(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const level = Number(String(formData.get("level") ?? "").replace(",", "."));
  if (!Number.isFinite(level) || level < 0 || level > 7) return { error: "admin.invalid_level" };
  const { error } = await supabase.rpc("admin_set_level", { p_user_id: String(formData.get("userId")), p_level: level });
  if (error) return adminError(error.message);
  adminRefresh();
  return { success: "saved" };
}

export async function adminSetRole(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const role = String(formData.get("role") ?? "");
  const { error } = await supabase.rpc("admin_set_platform_role", {
    p_user_id: String(formData.get("userId")),
    p_role: role === "" ? null : role,
  });
  if (error) return adminError(error.message);
  adminRefresh();
  return { success: "saved" };
}

export async function adminResolveReport(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const status = String(formData.get("status"));
  if (!["open", "resolved", "dismissed"].includes(status)) return { error: "generic" };
  const { error } = await supabase.rpc("admin_resolve_report", {
    p_report_id: String(formData.get("id")),
    p_status: status,
    p_note: String(formData.get("note") ?? ""),
  });
  if (error) return adminError(error.message);
  adminRefresh();
  return { success: "saved" };
}

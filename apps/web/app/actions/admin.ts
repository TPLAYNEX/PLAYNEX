"use server";

import { ORGANIZATION_STATUSES, type OrganizationStatus } from "@playnex/core";
import { revalidatePath } from "next/cache";
import { getPlatformRole, getUser } from "@/lib/auth";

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

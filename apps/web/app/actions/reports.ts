"use server";

import { reportSchema } from "@playnex/validation";
import { getUser } from "@/lib/auth";
import { formToObject, keepValues, type FormState } from "@/lib/forms";

/** Un usuario avisa a la administración de un problema. */
export async function createReport(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) return { fields: ["message"], values: keepValues(raw) };
  const { error } = await supabase.from("reports").insert({
    reporter_id: user.id,
    kind: parsed.data.kind,
    target_id: parsed.data.targetId ?? null,
    message: parsed.data.message,
  });
  if (error) return { error: error.message.includes("too_many_reports") ? "report.too_many" : "generic", values: keepValues(raw) };
  return { success: "reportSent" };
}

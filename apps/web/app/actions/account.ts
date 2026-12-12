"use server";

import { computeInitialLevel, LEVEL_QUESTIONS } from "@playnex/core";
import { fieldsWithErrors, profileUpdateSchema } from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { formToObject, type FormState } from "@/lib/forms";

export async function updateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };

  const raw = formToObject(formData);
  const input = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ""));
  const parsed = profileUpdateSchema.safeParse(input);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error) };

  const p = parsed.data;
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: p.displayName,
      ...(p.username ? { username: p.username } : {}),
      country_code: p.countryCode ?? null,
      dominant_hand: p.dominantHand ?? null,
      preferred_side: p.preferredSide ?? null,
      city: p.city ?? null,
      province: p.province ?? null,
      region: p.region ?? null,
    })
    .eq("id", user.id);

  if (error?.code === "23505") return { fields: ["usernameTaken"] };
  if (error) return { error: "generic" };
  revalidatePath("/[locale]/account", "page");
  return { success: "profileSaved" };
}

export async function saveInitialLevel(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };

  const answers = formToObject(formData);
  const level = computeInitialLevel(answers);
  if (level === null) {
    return { fields: LEVEL_QUESTIONS.filter((q) => !answers[q.id]).map((q) => q.id) };
  }

  const { data: sport } = await supabase.from("sports").select("id").eq("code", "padel").single();
  if (!sport) return { error: "generic" };

  const { error } = await supabase
    .from("player_sport_profiles")
    .upsert(
      { user_id: user.id, sport_id: sport.id, level, level_source: "self_assessment" },
      { onConflict: "user_id,sport_id" },
    );

  if (error) {
    return { error: error.code === "42501" ? "levelLocked" : "generic" };
  }

  const locale = await getLocale();
  revalidatePath("/[locale]/account", "page");
  return redirect({ href: { pathname: "/account", query: { level: "saved" } }, locale });
}

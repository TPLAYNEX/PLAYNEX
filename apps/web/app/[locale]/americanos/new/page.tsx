import { todayIn } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CreateAmericanoForm } from "@/components/americano-forms";
import { PageShell } from "@/components/ui";
import { requireUser } from "@/lib/auth";

export default async function NewAmericanoPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/americanos/new");
  const t = await getTranslations("Americanos");
  const { data: profile } = await supabase.from("profiles").select("time_zone").eq("id", user.id).single();
  const tz = profile?.time_zone ?? "Europe/Madrid";
  return (
    <PageShell title={t("newTitle")} subtitle={t("newSubtitle")}>
      <CreateAmericanoForm timeZone={tz} minDate={todayIn(tz)} />
    </PageShell>
  );
}

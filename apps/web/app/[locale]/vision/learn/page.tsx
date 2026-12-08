import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { LearnChat } from "@/components/vision/learn-chat";
import { requireUser } from "@/lib/auth";

export default async function LearnPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/learn");
  const t = await getTranslations("Vision.learn");
  const { data } = await supabase.from("vision_questions").select("question").eq("user_id", user.id).order("created_at", { ascending: false }).limit(8);
  const recent = [...new Set((data ?? []).map((r) => r.question as string))];
  return (
    <PageShell title={t("title")} subtitle={t("subtitle")}>
      <LearnChat recent={recent} />
    </PageShell>
  );
}

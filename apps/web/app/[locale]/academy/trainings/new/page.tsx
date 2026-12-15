import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { TrainingEditor } from "@/components/academy/forms";
import { PageShell } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadTrainingEditor } from "../load";

export default async function NewTrainingPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ a?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { a } = await searchParams;
  const { supabase } = await requireUser(locale, "/academy");
  const t = await getTranslations("Academy");
  if (!a || !/^[0-9a-f-]{36}$/i.test(a)) notFound();
  const data = await loadTrainingEditor(supabase, a, null);
  if (!data) notFound();
  return (
    <PageShell title={t("newTraining")} subtitle={t("editorHelp")}>
      <TrainingEditor academyId={a} training={null} recipients={data.recipients} assigned={[]} />
    </PageShell>
  );
}

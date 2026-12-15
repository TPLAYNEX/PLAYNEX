import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { TrainingEditor } from "@/components/academy/forms";
import { PageShell } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadTrainingEditor } from "../load";

export default async function EditTrainingPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ a?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { a } = await searchParams;
  const { supabase } = await requireUser(locale, "/academy");
  const t = await getTranslations("Academy");
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!a || !uuid.test(a) || !uuid.test(id)) notFound();
  const data = await loadTrainingEditor(supabase, a, id);
  if (!data?.training) notFound();
  return (
    <PageShell title={t("editTraining")} subtitle={t("editorHelp")}>
      <TrainingEditor academyId={a} training={data.training} recipients={data.recipients} assigned={data.assigned} />
    </PageShell>
  );
}

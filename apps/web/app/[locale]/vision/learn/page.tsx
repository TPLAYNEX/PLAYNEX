import { getTranslations, setRequestLocale } from "next-intl/server";
import { CoachChat } from "@/components/vision/coach-chat";
import { requireUser } from "@/lib/auth";

/** ENTRENADOR IA a pantalla completa: chat general con historial, sin necesidad de subir vídeos. */
export default async function LearnPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(locale, "/vision/learn");
  const t = await getTranslations("Vision.coach");
  return (
    <main className="mx-auto w-full max-w-6xl px-3 py-6 sm:px-6">
      <h1 className="mb-1 text-2xl font-black text-petrol">{t("title")}</h1>
      <p className="mb-4 text-sm text-muted">{t("subtitle")}</p>
      <CoachChat mode="general" fullPage suggestions={[t("s1"), t("s2"), t("s3"), t("s4")]} />
    </main>
  );
}

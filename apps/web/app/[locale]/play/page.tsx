import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";

/** Jugar: partidos abiertos y americanos. */
export default async function PlayPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Play");
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <p className="mt-1 text-muted">{t("subtitle")}</p>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="text-xl font-bold">{t("matchesTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("matchesText")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/matches" className={buttonClass.primary}>
              {t("seeMatches")}
            </Link>
            <Link href="/matches/new" className={buttonClass.secondary}>
              {t("createMatch")}
            </Link>
          </div>
        </Card>
        <Card>
          <h2 className="text-xl font-bold">{t("americanosTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("americanosText")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/americanos" className={buttonClass.primary}>
              {t("seeAmericanos")}
            </Link>
            <Link href="/americanos/new" className={buttonClass.secondary}>
              {t("createAmericano")}
            </Link>
          </div>
        </Card>
      </div>
    </main>
  );
}

import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";

const STAGES = [
  { key: "champion", points: 100 },
  { key: "final", points: 60 },
  { key: "semi", points: 36 },
  { key: "quarter", points: 20 },
  { key: "r16", points: 10 },
  { key: "played", points: 5 },
] as const;

/** «¿Cómo funciona el ranking?»: puntos, nivel y ámbitos explicados de forma sencilla. */
export default async function RankingsHowPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("RankingsHow");
  return (
    <main className="mx-auto w-full max-w-3xl space-y-5 px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>

      <Card data-testid="ranking-how-points">
        <h2 className="text-xl font-bold">{t("pointsTitle")}</h2>
        <p className="mt-1 text-sm text-muted">{t("pointsText")}</p>
        <h3 className="mt-4 font-semibold">{t("tournamentsTitle")}</h3>
        <table className="mt-2 w-full text-sm">
          <tbody className="divide-y divide-ink/10">
            {STAGES.map((s) => (
              <tr key={s.key}>
                <td className="py-1.5">{t(`stages.${s.key}`)}</td>
                <td className="py-1.5 text-right font-bold">{t("pts", { n: s.points })}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className="mt-4 font-semibold">{t("matchesTitle")}</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>{t("matchWin")}</li>
          <li>{t("matchPlayed")}</li>
        </ul>
        <p className="mt-3 text-xs text-muted">{t("matchesNote")}</p>
      </Card>

      <Card>
        <h2 className="text-xl font-bold">{t("levelTitle")}</h2>
        <p className="mt-1 text-sm">{t("levelText")}</p>
      </Card>

      <Card>
        <h2 className="text-xl font-bold">{t("scopesTitle")}</h2>
        <p className="mt-1 text-sm">{t("scopesText")}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>{t("scopeLocal")}</li>
          <li>{t("scopeProvince")}</li>
          <li>{t("scopeRegion")}</li>
          <li>{t("scopeNational")}</li>
        </ul>
        <p className="mt-3 text-sm">
          {t("profileNote")}{" "}
          <Link href="/account" className="font-semibold text-petrol underline">
            {t("profileLink")}
          </Link>
        </p>
      </Card>

      <Link href="/rankings" className="inline-block font-semibold text-petrol hover:underline">
        ← {t("back")}
      </Link>
    </main>
  );
}

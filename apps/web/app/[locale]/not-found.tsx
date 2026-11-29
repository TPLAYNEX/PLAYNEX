import { useTranslations } from "next-intl";
import { buttonClass } from "@/components/ui";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("NotFound");
  return (
    <main className="mx-auto max-w-lg px-6 py-20 text-center">
      <p className="text-6xl font-black">404</p>
      <h1 className="mt-4 text-2xl font-bold">{t("title")}</h1>
      <p className="mt-2 text-muted">{t("text")}</p>
      <Link href="/" className={`${buttonClass.primary} mt-8`}>
        {t("home")}
      </Link>
    </main>
  );
}

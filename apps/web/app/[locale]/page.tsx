import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { buttonClass } from "@/components/ui";
import { Link } from "@/i18n/navigation";

type PageProps = {
  params: Promise<{ locale: string }>;
};

export default function HomePage({ params }: PageProps) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("Home");

  const audiences = [
    { title: t("players"), text: t("playersText") },
    { title: t("clubs"), text: t("clubsText") },
    { title: t("organizers"), text: t("organizersText") },
  ];

  return (
    <main className="mx-auto flex max-w-5xl flex-col px-6">
      <section className="py-20">
        <span className="mb-6 inline-block rounded-full bg-brand px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand-ink">
          {t("badge")}
        </span>
        <h1 className="max-w-3xl text-5xl font-black leading-[1.05] tracking-tight text-petrol sm:text-7xl">
          {t("title")}
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-muted">{t("subtitle")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className={buttonClass.primary}>
            {t("ctaPlayer")}
          </Link>
          <Link href="/clubs/new" className={buttonClass.brand}>
            {t("ctaClub")}
          </Link>
        </div>

        <div className="mt-16 grid gap-4 sm:grid-cols-3">
          {audiences.map((item) => (
            <div key={item.title} className="rounded-2xl border border-ink/10 bg-white p-6">
              <h2 className="font-bold">{item.title}</h2>
              <p className="mt-2 text-sm text-muted">{item.text}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

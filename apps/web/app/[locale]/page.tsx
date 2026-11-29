import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Link } from "@/i18n/navigation";

type PageProps = {
  params: Promise<{ locale: string }>;
};

export default function HomePage({ params }: PageProps) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("Home");
  const otherLocale = locale === "es" ? "en" : "es";

  const audiences = [
    { title: t("players"), text: t("playersText") },
    { title: t("clubs"), text: t("clubsText") },
    { title: t("organizers"), text: t("organizersText") },
  ];

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col px-6 py-8">
      <header className="flex items-center justify-between">
        <span className="text-xl font-black tracking-tight">PLAYNEX</span>
        <Link
          href="/"
          locale={otherLocale}
          className="text-sm font-medium text-muted underline-offset-4 hover:underline"
        >
          {t("language")}
        </Link>
      </header>

      <section className="flex flex-1 flex-col justify-center py-20">
        <span className="mb-6 w-fit rounded-full bg-brand px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand-ink">
          {t("badge")}
        </span>
        <h1 className="max-w-3xl text-5xl font-black leading-[1.05] tracking-tight sm:text-7xl">
          {t("title")}
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-muted">{t("subtitle")}</p>

        <div className="mt-16 grid gap-4 sm:grid-cols-3">
          {audiences.map((item) => (
            <div key={item.title} className="rounded-2xl border border-ink/10 bg-white p-6">
              <h2 className="font-bold">{item.title}</h2>
              <p className="mt-2 text-sm text-muted">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-ink/10 pt-6 text-sm text-muted">{t("contact")}</footer>
    </main>
  );
}

import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

/** Directorio de clubes verificados. */
export default async function ClubsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Clubs");
  const supabase = await createClient();
  const { data } = await supabase
    .from("organizations")
    .select("id, name, slug, venues(city)")
    .eq("status", "active")
    .order("name")
    .limit(200);
  const clubs = (data ?? []) as unknown as { id: string; name: string; slug: string; venues: { city: string }[] }[];

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <p className="mt-1 text-muted">{t("subtitle")}</p>
      {clubs.length === 0 ? <p className="mt-8 text-muted">{t("none")}</p> : null}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {clubs.map((c) => (
          <Card key={c.id}>
            <h2 className="font-bold">{c.name}</h2>
            {c.venues[0]?.city ? <p className="text-sm text-muted">{c.venues[0].city}</p> : null}
            <div className="mt-3 flex gap-4 text-sm font-bold">
              <Link href={`/clubs/${c.slug}/book`} className="text-petrol hover:underline">
                {t("book")}
              </Link>
              <Link href={`/clubs/${c.slug}`} className="text-muted hover:underline">
                {t("info")}
              </Link>
            </div>
          </Card>
        ))}
      </div>
    </main>
  );
}

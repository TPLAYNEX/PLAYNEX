import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge, buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import type { AmericanoListItem } from "@/lib/americanos";
import { createClient } from "@/lib/supabase/server";

export default async function AmericanosPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Americanos");
  const supabase = await createClient();
  const { data } = await supabase.rpc("list_americanos");
  const list = (data ?? []) as AmericanoListItem[];

  const row = (a: AmericanoListItem) => {
    const when = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: a.time_zone,
    }).format(new Date(a.starts_at));
    return (
      <Card key={a.id} data-testid={`americano-${a.id}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <Link href={`/americanos/${a.id}`} className="text-lg font-bold hover:underline">
              {a.name}
            </Link>
            <p className="text-sm capitalize text-muted">{when}</p>
            <p className="text-sm text-muted">{a.location_name}</p>
          </div>
          <Badge tone={a.status === "open" ? "success" : "neutral"}>{t(`status.${a.status}`)}</Badge>
        </div>
        <p className="mt-2 text-sm font-semibold">{t("playersCount", { n: a.players, max: a.max_players })}</p>
      </Card>
    );
  };

  const mine = list.filter((a) => a.mine);
  const others = list.filter((a) => !a.mine && a.status !== "finished" && a.status !== "cancelled");

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
          <p className="mt-1 max-w-2xl text-muted">{t("subtitle")}</p>
        </div>
        <Link href="/americanos/new" className={buttonClass.brand}>
          {t("create")}
        </Link>
      </div>
      {mine.length > 0 ? (
        <>
          <h2 className="mt-8 text-lg font-bold">{t("mine")}</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">{mine.map(row)}</div>
        </>
      ) : null}
      <h2 className="mt-8 text-lg font-bold">{t("upcoming")}</h2>
      {others.length === 0 ? <p className="mt-2 text-muted">{t("none")}</p> : <div className="mt-3 grid gap-4 md:grid-cols-2">{others.map(row)}</div>}
    </main>
  );
}

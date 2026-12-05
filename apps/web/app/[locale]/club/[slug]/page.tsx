import { getTranslations } from "next-intl/server";
import { Alert, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getClubContext } from "@/lib/club";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ created?: string }>;
};

export default async function ClubSummaryPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  const { created } = await searchParams;
  const { supabase, org } = await getClubContext(locale, slug);
  const t = await getTranslations("ClubPanel.summary");

  const [{ data: venues }, { count: hoursCount }, { count: courtsCount }, { count: pricesCount }] = await Promise.all([
    supabase.from("venues").select("id, address_line").eq("organization_id", org.id),
    supabase.from("venue_opening_hours").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("courts").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("price_rules").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
  ]);

  const steps = [
    { key: "venue", done: Boolean(venues?.some((v) => v.address_line)), href: `/club/${slug}/venue` },
    { key: "hours", done: (hoursCount ?? 0) > 0, href: `/club/${slug}/venue` },
    { key: "courts", done: (courtsCount ?? 0) > 0, href: `/club/${slug}/courts` },
    { key: "prices", done: (pricesCount ?? 0) > 0, href: `/club/${slug}/prices` },
  ] as const;
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="space-y-6">
      {created ? <Alert tone="success">{t("created")}</Alert> : null}
      {org.status === "pending" ? <Alert>{t("pending")}</Alert> : null}
      {org.status === "suspended" ? <Alert tone="error">{t("suspended")}</Alert> : null}

      <Card>
        <h2 className="text-lg font-bold">{t("setupTitle", { done: doneCount, total: steps.length })}</h2>
        <ol className="mt-4 space-y-3">
          {steps.map((step, i) => (
            <li key={step.key} className="flex items-center justify-between gap-4 rounded-xl border border-ink/10 p-4">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${step.done ? "bg-brand text-brand-ink" : "bg-ink/5 text-muted"}`}
                >
                  {step.done ? "✓" : i + 1}
                </span>
                <div>
                  <p className="font-semibold">{t(`steps.${step.key}.title`)}</p>
                  <p className="text-sm text-muted">{t(`steps.${step.key}.text`)}</p>
                </div>
              </div>
              <Link href={step.href} className="shrink-0 text-sm font-semibold underline underline-offset-4">
                {step.done ? t("edit") : t("start")}
              </Link>
              <span className="sr-only">{step.done ? t("doneLabel") : t("todoLabel")}</span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

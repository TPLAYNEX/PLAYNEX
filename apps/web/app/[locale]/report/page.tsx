import { REPORT_KINDS } from "@playnex/validation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ReportForm } from "@/components/admin-forms";
import { PageShell } from "@/components/ui";
import { requireUser } from "@/lib/auth";

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ kind?: string; target?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { kind: k, target } = await searchParams;
  const kind = (REPORT_KINDS as readonly string[]).includes(k ?? "") ? k! : "other";
  const targetId = target && /^[0-9a-f-]{36}$/i.test(target) ? target : "";
  await requireUser(locale, `/report?kind=${kind}${targetId ? `&target=${targetId}` : ""}`);
  const t = await getTranslations("Report");
  return (
    <PageShell title={t("title")} subtitle={t("subtitle", { kind: t(`kinds.${kind}`) })}>
      <ReportForm kind={kind} targetId={targetId} />
    </PageShell>
  );
}

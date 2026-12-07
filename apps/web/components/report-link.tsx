import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

/** Enlace discreto para avisar a la administración de un problema. */
export async function ReportLink({ kind, targetId }: { kind: string; targetId: string }) {
  const t = await getTranslations("Report");
  return (
    <Link href={{ pathname: "/report", query: { kind, target: targetId } }} className="text-xs font-semibold text-muted underline-offset-4 hover:underline">
      {t("link")}
    </Link>
  );
}

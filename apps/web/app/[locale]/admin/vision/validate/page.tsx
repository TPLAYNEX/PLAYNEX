import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

/** Modo de validación: últimos análisis con resultado del motor biomecánico. */
export default async function ValidateListPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { supabase } = await requireAdmin(locale, "/admin/vision/validate");
  const t = await getTranslations("Vision.validate");
  const { data } = await supabase
    .from("vision_biomech_results")
    .select("analysis_id, score, confidence, classification, created_at, result")
    .order("created_at", { ascending: false })
    .limit(50);
  const rows = (data ?? []) as { analysis_id: string; score: number | null; confidence: number; classification: string; created_at: string; result: { stroke?: string } }[];
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="space-y-4">
      <Link href="/admin/vision" className="text-sm font-semibold text-muted hover:text-ink">
        ← {t("back")}
      </Link>
      <h2 className="text-xl font-bold">{t("title")}</h2>
      <p className="text-sm text-muted">{t("intro")}</p>
      <Card>
        {rows.length ? (
          <ul className="divide-y divide-ink/10 text-sm" data-testid="validate-list">
            {rows.map((r) => (
              <li key={r.analysis_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <b>{(r.result.stroke ?? "—").replace(/_/g, " ")}</b>
                  <span className="block text-xs text-muted">
                    {df.format(new Date(r.created_at))} · {r.score === null ? t("noScore") : `${(Number(r.score) / 10).toFixed(1)}/10`} · {t("confidenceShort", { pct: Math.round(Number(r.confidence) * 100) })} · {r.classification}
                  </span>
                </span>
                <Link href={`/admin/vision/validate/${r.analysis_id}`} className="rounded-full bg-mist px-3 py-1 text-xs font-bold hover:bg-brand/20">
                  {t("open")}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("empty")}</p>
        )}
      </Card>
    </div>
  );
}

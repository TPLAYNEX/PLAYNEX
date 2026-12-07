import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { deleteLabel } from "@/app/actions/vision";
import { Card } from "@/components/ui";
import { LabelTool } from "@/components/vision/forms";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

type L = { id: string; start_ms: number; end_ms: number; stroke: string; quality: string; errors: string[]; note: string | null };

export default async function LabelPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireAdmin(locale, `/admin/vision/label/${id}`);
  const t = await getTranslations("Vision.admin");
  const { data: video } = await supabase.from("vision_videos").select("id, title, storage_path, consent_training").eq("id", id).maybeSingle();
  if (!video?.storage_path || !video.consent_training) notFound();
  const [{ data: signed }, { data: labels }] = await Promise.all([
    supabase.storage.from("vision-videos").createSignedUrl(video.storage_path, 3600),
    supabase.from("vision_labels").select("id, start_ms, end_ms, stroke, quality, errors, note").eq("video_id", id).order("start_ms"),
  ]);
  if (!signed?.signedUrl) notFound();
  return (
    <div className="space-y-4">
      <Link href="/admin/vision" className="text-sm font-semibold text-muted hover:text-ink">
        ← {t("back")}
      </Link>
      <h2 className="text-xl font-bold">{video.title || t("labelingTitle")}</h2>
      <LabelTool videoId={video.id} src={signed.signedUrl} />
      <Card>
        <h3 className="font-bold">{t("labels", { n: (labels ?? []).length })}</h3>
        <ul className="mt-2 divide-y divide-ink/10 text-sm">
          {((labels ?? []) as L[]).map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 py-2">
              <span>
                {(l.start_ms / 1000).toFixed(2)}–{(l.end_ms / 1000).toFixed(2)} s · <span className="font-semibold">{t(`strokes.${l.stroke}` as "strokes.derecha")}</span> · {t(`qualities.${l.quality}` as "qualities.correct")}
                {l.errors.length ? ` · ${l.errors.join(", ")}` : ""}
              </span>
              <form action={deleteLabel}>
                <input type="hidden" name="id" value={l.id} />
                <button type="submit" className="font-semibold text-red-700 hover:underline">
                  {t("delete")}
                </button>
              </form>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

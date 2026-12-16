import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { ReferencesImportForm } from "@/components/vision/references-form";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

/**
 * Base de conocimiento GNOHUB (solo el equipo): referencias principales, perfiles de los golpes,
 * rangos validados y vídeos de referencia. El contenido se importa de forma privada (no está en el
 * código, que es público) y se puede ampliar con nuevas investigaciones, mediciones y correcciones.
 */
export default async function AdminReferencesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { supabase } = await requireAdmin(locale, "/admin/vision/references");
  const t = await getTranslations("Vision.references");
  const [{ data: refs }, { count: profiles }, { count: ranges }, { count: clips }, { data: pdfs }, { data: cfgs }] = await Promise.all([
    supabase.from("vision_references").select("slug, title, kind, status, is_primary, updated_at").order("is_primary", { ascending: false }).order("title"),
    supabase.from("vision_stroke_profiles").select("id", { count: "exact", head: true }),
    supabase.from("vision_reference_ranges").select("id", { count: "exact", head: true }).eq("status", "validated"),
    supabase.from("vision_reference_clips").select("id", { count: "exact", head: true }),
    supabase.storage.from("vision-references").list("", { limit: 100 }),
    supabase.from("vision_biomech_configs").select("version, status, provisional, activated_at").order("created_at", { ascending: false }),
  ]);
  const active = ((cfgs ?? []) as { version: string; status: string; provisional: boolean }[]).find((c) => c.status === "active");
  const list = (refs ?? []) as { slug: string; title: string; kind: string; status: string; is_primary: boolean; updated_at: string }[];
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <Link href="/admin/vision" className="text-sm text-muted hover:underline">
        ← {t("back")}
      </Link>
      <h1 className="text-2xl font-black text-petrol">{t("title")}</h1>
      <p className="text-sm text-muted">{t("intro")}</p>

      <Card>
        <h2 className="font-bold">{t("status")}</h2>
        <ul className="mt-2 space-y-1 text-sm" data-testid="references-status">
          <li>{t("countReferences", { n: list.length })}</li>
          <li>{t("countProfiles", { n: profiles ?? 0 })}</li>
          <li>{t("countRanges", { n: ranges ?? 0 })}</li>
          <li>{t("countClips", { n: clips ?? 0 })}</li>
          <li>{t("countPdfs", { n: (pdfs ?? []).filter((f) => f.name.endsWith(".pdf")).length })}</li>
          <li data-testid="biomech-config">{active ? t("engineActive", { version: active.version, kind: active.provisional ? t("provisional") : t("validatedCfg") }) : t("engineNone")}</li>
        </ul>
        {list.length ? (
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {list.map((r) => (
              <li key={r.slug} className="py-2">
                <b>{r.title}</b>
                <span className="block text-xs text-muted">
                  {t(`kinds.${r.kind}` as "kinds.manual")} · {r.is_primary ? t("primary") : t("secondary")} · {r.status}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <Card>
        <h2 className="font-bold">{t("importTitle")}</h2>
        <p className="mb-3 text-sm text-muted">{t("importHint")}</p>
        <ReferencesImportForm />
      </Card>
    </main>
  );
}

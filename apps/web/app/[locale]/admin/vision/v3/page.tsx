import { AnalysisForm } from "@/components/vision/analysis-form";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { V3Check } from "@/components/admin/v3-check";
import { requireAdmin } from "@/lib/admin";

/**
 * LABORATORIO V3 · FASE 1 (solo administración; permisos comprobados en el servidor).
 * Comprobación GRATUITA de los datos guardados de un análisis y simulación sin IA. La ejecución de
 * pago está desactivada en el servidor, también para administradores. No toca evaluaciones de jugadores.
 */
export default async function V3LabPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, role } = await requireAdmin(locale, "/admin/vision/v3");
  const t = await getTranslations("AdminV3");
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });
  const { data } = await supabase
    .from("vision_analyses")
    .select("id, created_at, stroke, laterality, vision_videos(stroke, laterality)")
    .not("keyframes_path", "is", null)
    .order("created_at", { ascending: false })
    .limit(30);
  const rows = (data ?? []) as unknown as { id: string; created_at: string; stroke: string | null; laterality: string | null; vision_videos: { stroke: string | null; laterality: string | null } | null }[];
  const options = rows.map((r) => ({
    id: r.id,
    label: `${df.format(new Date(r.created_at))} · ${r.stroke ?? r.vision_videos?.stroke ?? "?"} · ${(r.laterality ?? r.vision_videos?.laterality) === "left" ? t("left") : t("right")}`,
  }));
  return (
    <div className="space-y-4">
      {locale === "es" && (
        <section className="space-y-3 rounded-2xl border border-brand/40 p-4">
          <h2 className="text-xl font-black">Laboratorio de volea · Nueva evaluación</h2>
          <p>Sube el mismo vídeo u otra toma. Elige volea cortada de ataque, derecha y la mano del jugador. Cada envío crea un análisis independiente.</p>
          <p className="text-sm"><strong>Objetivo del golpe</strong> · Que la bola llegue con poco rebote al cristal de fondo o muera antes, dificultando el globo rival.</p>
          <p className="text-sm">La evaluación usa la versión de Vision configurada para administración. La IA genera consumo al enviar el análisis. El objetivo de coste es 0,30 USD por golpe, sin tope garantizado en este formulario.</p>
          <details>
            <summary className="cursor-pointer rounded-xl bg-brand px-4 py-3 font-bold text-black">Subir vídeo para evaluar</summary>
            <div className="mt-4"><AnalysisForm locale={locale} /></div>
          </details>
          <a className="block py-2 underline" href={`/${locale}/vision`}>Consultar notas e informes de Vision</a>
        </section>
      )}
      <h2 className="text-xl font-black text-petrol">{t("title")}</h2>
      <p className="text-sm text-muted">{t("intro")}</p>
      <V3Check options={options} superAdmin={role === "super_admin"} />
    </div>
  );
}

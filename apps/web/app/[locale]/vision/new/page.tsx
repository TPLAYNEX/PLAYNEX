import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/ui";
import { VisionAnalyzer } from "@/components/vision/analyzer";
import { requireUser } from "@/lib/auth";
import { playerContext, strokeGuides } from "@/lib/vision";
import { STROKE_CODES, type BiomechConfig } from "@playnex/core";
import type { EngineSpec, SetupProfile } from "@/components/vision/stroke-setup";

export default async function NewVisionAnalysis({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/new");
  const t = await getTranslations("Vision.analyzer");
  const guides = await strokeGuides(supabase);
  const { data: acc } = await supabase.rpc("vision_my_account");
  const account = ((acc ?? []) as { plan: string; used: number; free_limit: number; unlimited: boolean }[])[0] ?? { plan: "free", used: 0, free_limit: 3, unlimited: false };
  // Selección previa conectada al motor: perfiles de la memoria biomecánica y configuración activa
  const [{ data: profs }, { data: cfgRow }, player] = await Promise.all([
    supabase.from("vision_stroke_profiles").select("profile_no, title, objective, perspective, camera_distance, camera_height, analysis_priority").order("profile_no"),
    supabase.from("vision_biomech_configs").select("config").eq("status", "active").maybeSingle(),
    playerContext(supabase, user.id).catch(() => null),
  ]);
  const cfg = (cfgRow?.config ?? null) as BiomechConfig | null;
  const engine: Record<string, EngineSpec> = {};
  for (const [stroke, sp] of Object.entries(cfg?.strokes ?? {})) {
    engine[stroke] = {
      family: sp.family,
      weightsGroup: sp.weightsGroup,
      variables: sp.variables.map((v) => v.code),
      ranges: sp.variables.length,
      rules: (cfg?.rules ?? []).filter((r) => !r.families || r.families.includes(sp.family)).length,
      backswing: sp.backswing ?? null,
    };
  }
  const active = guides.filter((g) => g.active && g.category !== "other").sort((a, b) => STROKE_CODES.indexOf(a.stroke) - STROKE_CODES.indexOf(b.stroke));
  return (
    <PageShell title={t("pageTitle")} subtitle={t("pageSubtitle")} wide>
      <VisionAnalyzer
        userId={user.id}
        account={account}
        guides={active.map(({ stroke, category }) => ({ stroke, category }))}
        profiles={(profs ?? []) as SetupProfile[]}
        engine={engine}
        defaultLaterality={player?.dominantHand === "left" || player?.dominantHand === "right" ? player.dominantHand : null}
      />
    </PageShell>
  );
}

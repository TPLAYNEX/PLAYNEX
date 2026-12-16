"use server";

import { validateBiomechConfig, type BiomechConfig } from "@playnex/core";
import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import type { FormState } from "@/lib/forms";

/**
 * Importa de forma PRIVADA la base de conocimiento GNOHUB (texto de las referencias, perfiles de los
 * golpes y artículos de la memoria) desde el archivo que entrega el propietario, y guarda los PDF
 * originales en el almacén privado. El contenido nunca pasa por el repositorio (que es público).
 * Solo el equipo de soporte puede hacerlo (lo garantiza la seguridad de la base de datos).
 * Se puede repetir: actualiza lo que ya existe y añade lo nuevo (ampliable con nuevas versiones).
 */
type ImportFile = {
  format?: string;
  references?: { slug: string; title: string; kind: string; version?: string; is_primary?: boolean; status?: string; body?: string; notes?: string; pdf?: string }[];
  profiles?: Record<string, unknown>[];
  knowledge?: { slug: string; title: string; category: string; stroke_category?: string | null; tags?: string[]; body: string; sort?: number }[];
  /** Configuración del motor biomecánico (Documento 03): se guarda como versión nueva y se activa. */
  biomech_config?: BiomechConfig & { notes?: string };
};

const PROFILE_FIELDS = [
  "profile_no", "slug", "title", "strokes", "objective", "preparation", "kinetic_chain", "impact", "finish", "physical", "errors",
  "indicators", "perspective", "optimal_view", "camera_distance", "camera_height", "analysis_priority", "technical_reference",
  "knowledge_version", "mechanics", "relevant_joints", "priority_variables", "segment_relations", "error_consequences", "observability",
] as const;

export async function importReferences(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await getUser();
  if (!user) return { error: "notLoggedIn" };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 5_000_000) return { error: "generic", fields: ["file"] };
  let data: ImportFile;
  try {
    data = JSON.parse(await file.text()) as ImportFile;
  } catch {
    return { error: "generic", fields: ["file"] };
  }
  if (data.format !== "gnohub-import") return { error: "generic", fields: ["file"] };

  // 1) Referencias (texto completo)
  const ids = new Map<string, string>();
  for (const r of data.references ?? []) {
    const { data: row, error } = await supabase
      .from("vision_references")
      .upsert(
        { slug: r.slug, title: r.title, kind: r.kind, version: r.version ?? null, is_primary: Boolean(r.is_primary), status: r.status ?? "draft", body: r.body ?? "", notes: r.notes ?? null, updated_at: new Date().toISOString() },
        { onConflict: "slug" },
      )
      .select("id, slug")
      .single();
    if (error || !row) return { error: "generic" };
    ids.set(row.slug, row.id);
  }

  // 2) Perfiles de los golpes
  const manualId = [...ids.entries()].find(([s]) => s.includes("manual"))?.[1] ?? null;
  const guideId = [...ids.entries()].find(([s]) => s.includes("guia"))?.[1] ?? null;
  const profiles = (data.profiles ?? []).map((p) => ({
    ...Object.fromEntries(PROFILE_FIELDS.filter((f) => p[f] !== undefined).map((f) => [f, p[f]])),
    manual_id: manualId,
    capture_guide_id: guideId,
    updated_at: new Date().toISOString(),
  }));
  if (profiles.length) {
    const { error } = await supabase.from("vision_stroke_profiles").upsert(profiles, { onConflict: "profile_no" });
    if (error) return { error: "generic" };
  }

  // 3) Artículos de la memoria del chat
  const knowledge = (data.knowledge ?? []).map((k) => ({
    slug: k.slug,
    title: k.title.slice(0, 160),
    category: k.category,
    stroke_category: k.stroke_category ?? null,
    tags: k.tags ?? [],
    body: k.body,
    status: "validated",
    sort: k.sort ?? 100,
    updated_at: new Date().toISOString(),
    updated_by: user.id,
  }));
  if (knowledge.length) {
    const { error } = await supabase.from("vision_knowledge").upsert(knowledge, { onConflict: "slug" });
    if (error) return { error: "generic" };
  }

  // 4) Configuración del motor biomecánico: se comprueba y se activa (la anterior queda archivada)
  if (data.biomech_config) {
    const cfg = data.biomech_config;
    const problems = validateBiomechConfig(cfg);
    if (problems.length) {
      console.error("biomech_config", problems);
      return { error: "generic" };
    }
    const { data: sport } = await supabase.from("sports").select("id").eq("code", "padel").single();
    await supabase.from("vision_biomech_configs").update({ status: "archived" }).eq("status", "active").neq("version", cfg.version);
    const { error } = await supabase.from("vision_biomech_configs").upsert(
      {
        sport_id: sport?.id,
        version: cfg.version,
        status: "active",
        provisional: cfg.status !== "validated",
        config: cfg,
        notes: cfg.notes ?? null,
        activated_at: new Date().toISOString(),
      },
      { onConflict: "sport_id,version" },
    );
    if (error) return { error: "generic" };
  }

  // 5) Documentos originales (PDF), en el almacén privado
  for (const pdf of formData.getAll("pdfs")) {
    if (!(pdf instanceof File) || pdf.size === 0 || pdf.type !== "application/pdf" || pdf.size > 50_000_000) continue;
    const name = pdf.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(0, 120);
    await supabase.storage.from("vision-references").upload(name, pdf, { contentType: "application/pdf", upsert: true });
  }

  revalidatePath("/[locale]/admin/vision/references", "page");
  return { success: "saved" };
}

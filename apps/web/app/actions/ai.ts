"use server";

import { revalidatePath } from "next/cache";
import { gatewayFetch } from "@/lib/ai-gateway";
import { getPlatformRole, getUser } from "@/lib/auth";
import type { FormState } from "@/lib/forms";

const TOPICS = ["technique", "tactics", "biomechanics", "methodology", "other"] as const;

async function staff() {
  const { supabase, user } = await getUser();
  if (!user || !(await getPlatformRole(supabase, user.id))) return null;
  return supabase;
}

const done = () => revalidatePath("/[locale]/admin/ai", "page");

/** Añade o edita un conocimiento propio (queda aprobado al guardarlo). */
export async function saveAiKnowledge(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await staff();
  if (!supabase) return { error: "notLoggedIn" };
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const topic = String(formData.get("topic") ?? "other");
  const values = { title, body, topic };
  const fields = [title.length < 2 && "title", body.length < 1 && "body"].filter(Boolean) as string[];
  if (fields.length) return { fields, values };
  const row = { title: title.slice(0, 300), body: body.slice(0, 60000), topic: (TOPICS as readonly string[]).includes(topic) ? topic : "other" };
  const { error } = /^[0-9a-f-]{36}$/i.test(id)
    ? await supabase.from("ai_knowledge").update(row).eq("id", id)
    : await supabase.from("ai_knowledge").insert({ ...row, source: "own", status: "approved" });
  if (error) return { error: error.message.includes("playnex_managed") ? "aiPlaynexManaged" : "generic", values };
  done();
  return { success: "saved" };
}

/** Aprobar, rechazar o volver a dejar pendiente una propuesta (nunca cambia el texto aprobado). */
export async function setAiKnowledgeStatus(formData: FormData): Promise<void> {
  const supabase = await staff();
  if (!supabase) return;
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["approved", "rejected", "pending"].includes(status)) return;
  await supabase.from("ai_knowledge").update({ status }).eq("id", id);
  done();
}

export async function deleteAiKnowledge(formData: FormData): Promise<void> {
  const supabase = await staff();
  if (!supabase) return;
  const id = String(formData.get("id") ?? "");
  if (/^[0-9a-f-]{36}$/i.test(id)) await supabase.from("ai_knowledge").delete().eq("id", id);
  done();
}

/** Registra un PDF ya subido al almacén: el servidor de IA lo lee y lo convierte en conocimientos. */
export async function registerAiDocument(title: string, storagePath: string): Promise<{ ok: boolean }> {
  const supabase = await staff();
  if (!supabase) return { ok: false };
  const { error } = await supabase.from("ai_documents").insert({ title: title.slice(0, 200) || "Documento", storage_path: storagePath });
  done();
  return { ok: !error };
}

export async function deleteAiDocument(formData: FormData): Promise<void> {
  const supabase = await staff();
  if (!supabase) return;
  const id = String(formData.get("id") ?? "");
  const { data } = await supabase.from("ai_documents").select("storage_path").eq("id", id).maybeSingle();
  if (data) {
    await supabase.storage.from("ai-documents").remove([data.storage_path as string]);
    await supabase.from("ai_documents").delete().eq("id", id);
  }
  done();
}

/** Instrucciones del propietario, temas que investigar y cada cuánto. */
export async function saveAiSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await staff();
  if (!supabase) return { error: "notLoggedIn" };
  const instructions = String(formData.get("instructions") ?? "").slice(0, 8000);
  const visionInstructions = String(formData.get("vision_instructions") ?? "").slice(0, 8000);
  const topics = String(formData.get("topics") ?? "")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 20);
  const hours = Math.max(0, Math.min(24 * 90, Number(formData.get("every") ?? 168) || 0));
  const rows = [
    { key: "instructions", value: instructions },
    { key: "vision_instructions", value: visionInstructions },
    { key: "research_topics", value: topics },
    { key: "research_every_hours", value: hours },
  ];
  const { error } = await supabase.from("ai_settings").upsert(rows);
  done();
  return error ? { error: "generic" } : { success: "saved" };
}

/** Acciones inmediatas en el servidor de IA. */
export async function runAiTask(formData: FormData): Promise<void> {
  const supabase = await staff();
  if (!supabase) return;
  const task = String(formData.get("task") ?? "");
  if (task === "research") await gatewayFetch("/v1/research/run", { method: "POST", body: "{}" }, 300000);
  if (task === "sync") await gatewayFetch("/v1/sync", { method: "POST", body: "{}" }, 300000);
  done();
}

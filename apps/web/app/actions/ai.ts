"use server";

import { revalidatePath } from "next/cache";
import { gatewayFetch } from "@/lib/ai-gateway";
import { getPlatformRole, getUser } from "@/lib/auth";
import { countChars, INSTRUCTIONS_MAX, nextMeta, normalizeInstructions, sha256Hex, type InstructionsMeta } from "@playnex/core";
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

/** Resultado del guardado de las instrucciones: con la comprobación de integridad. */
export type SettingsState = FormState & {
  check?: { field: "instructions" | "vision_instructions" | "vision_instructions_v2"; chars: number; version: number; sha256: string; intact: boolean }[];
  over?: { field: string; chars: number }[];
};

/**
 * Guarda una instrucción permanente SIN RECORTAR: si se pasa del límite no se guarda nada y se
 * avisa. Después lo vuelve a leer de la base de datos y comprueba que es exactamente lo enviado
 * (mismos caracteres y misma huella SHA-256, también la calculada en el navegador).
 */
async function saveInstruction(
  supabase: NonNullable<Awaited<ReturnType<typeof staff>>>,
  key: "instructions" | "vision_instructions" | "vision_instructions_v2",
  text: string,
  browser: { chars: number | null; sha256: string | null },
): Promise<{ field: typeof key; chars: number; version: number; sha256: string; intact: boolean } | null> {
  const chars = countChars(text);
  const sha256 = await sha256Hex(text);
  const { data: prevRow } = await supabase.from("ai_settings").select("value").eq("key", `${key}_meta`).maybeSingle();
  const meta = nextMeta(prevRow?.value as Partial<InstructionsMeta> | null, chars, sha256, new Date());
  const { error } = await supabase.from("ai_settings").upsert([
    { key, value: text },
    { key: `${key}_meta`, value: meta },
  ]);
  if (error) {
    console.error("save_instructions", key, error.message);
    return null;
  }
  const { data: back } = await supabase.from("ai_settings").select("value").eq("key", key).maybeSingle();
  const stored = typeof back?.value === "string" ? back.value : null;
  const intact =
    stored !== null &&
    stored === text &&
    (await sha256Hex(stored)) === sha256 &&
    (browser.chars === null || browser.chars === chars) &&
    (browser.sha256 === null || browser.sha256 === sha256);
  return { field: key, chars, version: meta.version, sha256, intact };
}

/** Instrucciones del propietario (generales y de Vision), temas que investigar y cada cuánto. */
export async function saveAiSettings(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const supabase = await staff();
  if (!supabase) return { error: "notLoggedIn" };
  // Sin recortes: el texto se guarda tal cual (solo se unifican los saltos de línea del formulario)
  const instructions = normalizeInstructions(String(formData.get("instructions") ?? ""));
  const visionInstructions = normalizeInstructions(String(formData.get("vision_instructions") ?? ""));
  const hasV2 = formData.has("vision_instructions_v2");
  const visionV2 = normalizeInstructions(String(formData.get("vision_instructions_v2") ?? ""));
  const values = { instructions, vision_instructions: visionInstructions, ...(hasV2 ? { vision_instructions_v2: visionV2 } : {}) };
  const over = [
    { field: "vision_instructions", chars: countChars(visionInstructions) },
    ...(hasV2 ? [{ field: "vision_instructions_v2", chars: countChars(visionV2) }] : []),
    { field: "instructions", chars: countChars(instructions) },
  ].filter((x) => x.chars > INSTRUCTIONS_MAX);
  if (over.length) return { error: "instructionsTooLong", over, values };
  const num = (k: string) => {
    const v = formData.get(k);
    return v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
  };
  const str = (k: string) => {
    const v = String(formData.get(k) ?? "");
    return /^[0-9a-f]{64}$/.test(v) ? v : null;
  };
  const topics = String(formData.get("topics") ?? "")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 20);
  const hours = Math.max(0, Math.min(24 * 90, Number(formData.get("every") ?? 168) || 0));
  const check = [
    await saveInstruction(supabase, "vision_instructions", visionInstructions, { chars: num("vision_chars"), sha256: str("vision_sha256") }),
    await saveInstruction(supabase, "instructions", instructions, { chars: num("instructions_chars"), sha256: str("instructions_sha256") }),
    ...(hasV2 ? [await saveInstruction(supabase, "vision_instructions_v2", visionV2, { chars: num("visionv2_chars"), sha256: str("visionv2_sha256") })] : []),
  ];
  const { error } = await supabase.from("ai_settings").upsert([
    { key: "research_topics", value: topics },
    { key: "research_every_hours", value: hours },
  ]);
  done();
  if (error || check.some((c) => c === null)) return { error: "generic", values };
  const ok = check as NonNullable<(typeof check)[number]>[];
  if (ok.some((c) => !c.intact)) return { error: "instructionsMismatch", check: ok, values };
  return { success: "instructionsSaved", check: ok };
}

/**
 * Prueba de capacidad en PRODUCCIÓN sin tocar las instrucciones reales: guarda textos de 20.000 y
 * 50.000 caracteres en una clave de prueba, los vuelve a leer, compara y borra la clave.
 */
export async function testInstructionsCapacity(): Promise<{ results: { chars: number; stored: number; intact: boolean }[]; error?: string }> {
  const supabase = await staff();
  if (!supabase) return { results: [], error: "notLoggedIn" };
  const unit = "PROMPT MAESTRO GNOHUB · apartado ñ áé 🎾\n";
  const results: { chars: number; stored: number; intact: boolean }[] = [];
  for (const n of [20_000, 50_000]) {
    const text = Array.from(unit.repeat(Math.ceil(n / countChars(unit)))).slice(0, n).join("");
    const { error } = await supabase.from("ai_settings").upsert({ key: "instructions_selftest", value: text });
    const { data } = await supabase.from("ai_settings").select("value").eq("key", "instructions_selftest").maybeSingle();
    const stored = typeof data?.value === "string" ? data.value : "";
    results.push({ chars: n, stored: countChars(stored), intact: !error && stored === text && (await sha256Hex(stored)) === (await sha256Hex(text)) });
  }
  await supabase.from("ai_settings").delete().eq("key", "instructions_selftest");
  return { results };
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

/**
 * Ajustes de la evaluación y del consumo (solo el equipo): versión de la evaluación para jugadores
 * y para administración, escala cualitativa (provisional), avisos de consumo y límites de chat.
 */
export async function saveAiAdvanced(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await staff();
  if (!supabase) return { error: "notLoggedIn" };
  const ver = (k: string) => (formData.get(k) === "v2" ? "v2" : "v1");
  const bands = String(formData.get("bands") ?? "")
    .split("\n")
    .map((l) => /^\s*(\d{1,3})\s*[+:\-–]?\s*(.+?)\s*$/.exec(l))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ min: Math.min(100, Number(m[1])), label: m[2]!.slice(0, 80) }))
    .sort((a, b) => b.min - a.min);
  if (!bands.length || bands[bands.length - 1]!.min !== 0) return { error: "bandsInvalid" };
  const alerts = String(formData.get("alerts") ?? "")
    .split(/[,\s]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 1000)
    .slice(0, 6);
  const lim = (k: string, d: number) => Math.max(0, Math.min(1000, Math.round(Number(formData.get(k)) || d)));
  const { error } = await supabase.from("ai_settings").upsert([
    { key: "vision_eval", value: { players: ver("players"), staff: ver("staff") } },
    { key: "vision_score_bands", value: bands },
    { key: "ai_budget_alerts", value: alerts },
    { key: "ai_limits", value: { chat_daily: lim("chat_daily", 40), analysis_chat_daily: lim("analysis_chat_daily", 30) } },
  ]);
  done();
  return error ? { error: "generic" } : { success: "saved" };
}

/** Correcciones de entrenadores: activar/desactivar, editar o borrar una a una (solo el equipo). */
export async function manageCorrection(formData: FormData): Promise<void> {
  const supabase = await staff();
  if (!supabase) return;
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const op = String(formData.get("op") ?? "");
  if (op === "toggle") await supabase.from("vision_diagnosis_reviews").update({ active: formData.get("active") === "true" }).eq("id", id);
  else if (op === "delete") await supabase.from("vision_diagnosis_reviews").delete().eq("id", id);
  else if (op === "edit") {
    const text = String(formData.get("text") ?? "").trim().slice(0, 1000);
    if (text) await supabase.from("vision_diagnosis_reviews").update({ verdict: "modify", modified_text: text, updated_at: new Date().toISOString() }).eq("id", id);
  }
  done();
}

/** Restaura una versión anterior de las instrucciones (la actual queda guardada en el historial). */
export async function restoreInstructions(formData: FormData): Promise<void> {
  const supabase = await staff();
  if (!supabase) return;
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  const { data } = await supabase.from("ai_settings_history").select("key, value").eq("id", id).maybeSingle();
  if (!data || typeof data.value !== "string") return;
  const key = data.key as "instructions" | "vision_instructions" | "vision_instructions_v2";
  const text = data.value;
  const chars = countChars(text);
  const sha256 = await sha256Hex(text);
  const { data: prevRow } = await supabase.from("ai_settings").select("value").eq("key", `${key}_meta`).maybeSingle();
  const meta = nextMeta(prevRow?.value as Partial<InstructionsMeta> | null, chars, sha256, new Date());
  await supabase.from("ai_settings").upsert([
    { key, value: text },
    { key: `${key}_meta`, value: meta },
  ]);
  done();
}

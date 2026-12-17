import { getUser } from "@/lib/auth";

/**
 * Historial del Entrenador IA (solo las conversaciones propias: RLS).
 *   GET ?q=texto        → lista (busca en títulos y mensajes)
 *   GET ?id=…           → mensajes de una conversación
 *   GET ?analysis=…     → la conversación de un análisis y sus mensajes
 *   PATCH {id, title}   → renombrar
 *   DELETE ?id=…        → eliminar (con sus mensajes)
 */
const UUID = /^[0-9a-f-]{36}$/i;
const noStore = { headers: { "cache-control": "no-store" } };

export async function GET(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const id = sp.get("id");
  const analysis = sp.get("analysis");
  if (id || analysis) {
    let convId = id && UUID.test(id) ? id : null;
    if (!convId && analysis && UUID.test(analysis)) {
      const { data } = await supabase.from("ai_conversations").select("id").eq("analysis_id", analysis).order("created_at").limit(1).maybeSingle();
      convId = data?.id ?? null;
    }
    if (!convId) return Response.json({ conversation: null, messages: [] }, noStore);
    const [{ data: conv }, { data: msgs }] = await Promise.all([
      supabase.from("ai_conversations").select("id, title, analysis_id, updated_at").eq("id", convId).maybeSingle(),
      supabase.from("ai_messages").select("id, role, content, created_at").eq("conversation_id", convId).order("id"),
    ]);
    if (!conv) return Response.json({ conversation: null, messages: [] }, noStore);
    return Response.json({ conversation: conv, messages: msgs ?? [] }, noStore);
  }
  const q = (sp.get("q") ?? "").trim().slice(0, 100).replace(/[%_,()]/g, " ");
  let ids: string[] | null = null;
  if (q.length >= 2) {
    const { data } = await supabase.from("ai_messages").select("conversation_id").ilike("content", `%${q}%`).limit(200);
    ids = [...new Set((data ?? []).map((r) => r.conversation_id as string))];
  }
  let query = supabase.from("ai_conversations").select("id, title, updated_at").is("analysis_id", null).order("updated_at", { ascending: false }).limit(100);
  if (q.length >= 2) query = query.or(`title.ilike.%${q}%${ids?.length ? `,id.in.(${ids.join(",")})` : ""}`);
  const { data } = await query;
  return Response.json({ conversations: data ?? [] }, noStore);
}

export async function PATCH(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string; title?: string } | null;
  if (!body?.id || !UUID.test(body.id)) return Response.json({ error: "bad_request" }, { status: 400 });
  const title = String(body.title ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!title) return Response.json({ error: "bad_request" }, { status: 400 });
  const { error } = await supabase.from("ai_conversations").update({ title }).eq("id", body.id);
  return Response.json({ ok: !error }, noStore);
}

export async function DELETE(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return Response.json({ error: "bad_request" }, { status: 400 });
  const { error } = await supabase.from("ai_conversations").delete().eq("id", id);
  return Response.json({ ok: !error }, noStore);
}

import { aiConfig, aiStream, NAMING } from "@/lib/ai-openai";
import { getUser } from "@/lib/auth";

type EvalRow = { created_at: string; stroke: string | null; overall: number | null; strengths: { label: string }[]; issues: { label: string }[] };

/**
 * La IA propone qué mejoraría de un jugador de la academia y qué entrenar, a partir de las
 * evaluaciones que el jugador ha incluido en su evaluación general, su evolución y las
 * observaciones del entrenador. Solo para el equipo técnico de la academia. Se guarda la última.
 */
export async function POST(request: Request) {
  if (!aiConfig()) return Response.json({ error: "ai_offline" }, { status: 503 });
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { academyId?: unknown; playerId?: unknown };
  const uuid = /^[0-9a-f-]{36}$/i;
  const academyId = typeof body.academyId === "string" && uuid.test(body.academyId) ? body.academyId : null;
  const playerId = typeof body.playerId === "string" && uuid.test(body.playerId) ? body.playerId : null;
  if (!academyId || !playerId) return Response.json({ error: "generic" }, { status: 400 });

  // Solo el equipo técnico ve la plantilla; así se comprueba el permiso
  const { data: roster } = await supabase.rpc("academy_roster", { p_academy: academyId });
  const player = ((roster ?? []) as { user_id: string; role: string; status: string; name: string; level: number | null }[]).find(
    (r) => r.user_id === playerId && r.role === "player" && r.status === "active",
  );
  if (!player) return Response.json({ error: "forbidden" }, { status: 403 });

  const [{ data: evData }, { data: notes }, { data: asg }] = await Promise.all([
    supabase.rpc("academy_player_evaluations", { p_academy: academyId, p_player: playerId }),
    supabase.from("academy_player_notes").select("notes").eq("academy_id", academyId).eq("player_id", playerId).maybeSingle(),
    supabase.from("academy_training_assignments").select("assigned_at, academy_trainings(title)").eq("user_id", playerId).order("assigned_at", { ascending: false }).limit(5),
  ]);
  const evals = ((evData ?? []) as EvalRow[]).filter((e) => e.overall !== null);

  const lines: string[] = [];
  lines.push(`Jugador: ${player.name}${player.level !== null ? `, nivel ${Number(player.level).toFixed(2)} (escala 0–7)` : ""}.`);
  if (evals.length) {
    lines.push(`Evaluaciones de golpes incluidas en su evaluación general (de la más antigua a la más reciente):`);
    for (const e of evals.slice(-25)) {
      lines.push(
        `- ${e.created_at.slice(0, 10)} · ${e.stroke ?? "golpe"}: ${Number(e.overall).toFixed(1)}/10` +
          (e.strengths.length ? ` · bien: ${e.strengths.map((s) => s.label).join("; ")}` : "") +
          (e.issues.length ? ` · a mejorar: ${e.issues.slice(0, 4).map((s) => s.label).join("; ")}` : ""),
      );
    }
  } else {
    lines.push("Todavía no tiene evaluaciones de golpes incluidas en su evaluación general.");
  }
  const observations = String(notes?.notes ?? "").trim();
  lines.push(observations ? `Observaciones del entrenador:\n${observations}` : "El entrenador no ha escrito observaciones.");
  const recent = ((asg ?? []) as unknown as { academy_trainings: { title: string } | null }[]).map((x) => x.academy_trainings?.title).filter(Boolean);
  if (recent.length) lines.push(`Últimos entrenamientos enviados: ${recent.join("; ")}.`);

  const system = [
    "Eres el asistente técnico de una academia de pádel en GNOHUB. Hablas al ENTRENADOR sobre uno de sus jugadores, en español, claro y práctico.",
    "Usa SOLO los datos que se te dan (evaluaciones medidas por vídeo, evolución y observaciones del entrenador). No inventes notas ni datos del jugador. Si hay pocos datos, dilo y sé prudente.",
    "Las observaciones del entrenador tienen prioridad: úsalas para concretar.",
    "Estructura: 1) Resumen del jugador y su evolución (2-3 frases). 2) Lo que más mejoraría (máximo 3 prioridades), con el porqué. 3) Propuesta de entrenamiento: ejercicios concretos ordenados por partes (calentamiento, activación, parte técnica, parte táctica, parte dinámica), indicando para cada uno el tipo (ataque, transición, defensa, situación táctica o bola viva) y los minutos. 4) Qué vigilar en los próximos análisis.",
    NAMING,
    "No des diagnósticos médicos. Usa listas cortas y negritas solo en lo importante.",
  ].join("\n");

  const stream = await aiStream({
    system,
    messages: [{ role: "user", content: `${lines.join("\n")}\n\n¿Qué mejorarías de este jugador y qué entrenamiento le pondrías?` }],
    webSearch: false,
    maxTokens: 5000,
    status: "thinking",
    effort: "low",
    log: { supabase, userId: user.id, task: "academy_player" },
    onDone: async (text) => {
      await supabase
        .from("academy_player_notes")
        .upsert(
          { academy_id: academyId, player_id: playerId, notes: observations, ai_proposal: text.slice(0, 20000), ai_at: new Date().toISOString(), updated_by: user.id },
          { onConflict: "academy_id,player_id" },
        );
    },
  });
  if (!stream) return Response.json({ error: "ai_offline" }, { status: 503 });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
}

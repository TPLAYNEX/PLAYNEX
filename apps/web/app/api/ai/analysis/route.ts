import { checkPositions, reportFromEval, POINTS_KEYS, POINTS_MAX, POINTS_NAMES, positionScore, sortGnoErrors, type BiomechResult, reliability, RETIRED_AREAS, strokeScore, VISUAL_ITEMS } from "@playnex/core";
import { aiConfig, aiStream, NAMING, type AiContent } from "@/lib/ai-openai";
import { getUser } from "@/lib/auth";
import { coachMethodology, playerContext, strokeGuides, type StoredEvaluation } from "@/lib/vision";
import { parseStoredReview, videoSheets } from "@/lib/vision-visual";

/**
 * La IA (OpenAI) y un análisis de Vision. Recibe el vídeo del golpe (vista general + cámara lenta) y los datos REALES medidos
 * (notas, posiciones, puntos fuertes y a mejorar), según la metodología del entrenador o la nuestra.
 *   mode "complement" → se pide solo al abrir el informe: completa el análisis y da ejercicios.
 *   mode "summary"    → botón «Análisis con IA»: resume el análisis realizado.
 *   mode "intro"      → resumen de unas 10 líneas con el que empieza el chat «¿Qué quieres aprender hoy?»
 *                       cuando se abre desde el análisis, acabando con una pregunta.
 * Siempre con puntos fuertes y puntos a mejorar.
 * El complemento y el resumen se guardan (si ya existen, se devuelven); el del chat se rehace siempre.
 */
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const streamHeaders = { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" };

export async function POST(request: Request) {
  if (!aiConfig()) return Response.json({ error: "ai_offline" }, { status: 503 });
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { analysisId?: unknown; mode?: unknown; withPosition?: unknown };
  const id = typeof body.analysisId === "string" && /^[0-9a-f-]{36}$/i.test(body.analysisId) ? body.analysisId : null;
  if (!id) return Response.json({ error: "generic" }, { status: 400 });
  const withPosition = body.withPosition === true;
  const mode = body.mode === "summary" ? "summary" : body.mode === "intro" ? "intro" : "complement";
  // El resumen con la biomecánica en la nota es otro distinto (y se guarda aparte)
  const kind = mode === "summary" && withPosition ? "summary_position" : mode;

  // Ya hecho: se devuelve el guardado sin volver a pedirlo
  const { data: savedRows } = await supabase.from("ai_analysis_reviews").select("kind, content").eq("analysis_id", id);
  const savedOf = (k: string) => ((savedRows ?? []) as { kind: string; content: string }[]).find((r) => r.kind === k)?.content ?? null;
  // El resumen del chat se hace siempre de nuevo (con los datos y la revisión actuales)
  const saved = kind === "intro" ? null : savedOf(kind);
  if (saved) return new Response(sse("token", saved) + sse("done", { saved: true }), { headers: streamHeaders });
  // Informe de un análisis evaluado por OpenAI: se escribe con lo ya evaluado, SIN otra llamada de pago
  if (mode === "complement") {
    const visualContent = savedOf("visual");
    const { points: pts } = parseStoredReview(visualContent);
    if (pts && visualContent) {
      const text = reportFromEval(JSON.parse(visualContent) as Parameters<typeof reportFromEval>[0]);
      await supabase.from("ai_analysis_reviews").insert({ analysis_id: id, kind: "complement", content: text, model: "gnohub-report" });
      return new Response(sse("token", text) + sse("done", { saved: true }), { headers: streamHeaders });
    }
  }

  // Solo se ve lo que los permisos dejan ver (el dueño y su entrenador)
  const { data: analysis } = await supabase
    .from("vision_analyses")
    .select("id, impact_frame_path, keyframes_path, frames_with_player, vision_videos(user_id, stroke, camera_view)")
    .eq("id", id)
    .maybeSingle();
  if (!analysis) return Response.json({ error: "notFound" }, { status: 404 });
  const video = analysis.vision_videos as unknown as { user_id: string; stroke: string | null; camera_view: string };

  const [{ data: evalData }, { data: metricsData }] = await Promise.all([
    supabase.from("vision_evaluations").select("*").eq("analysis_id", id).maybeSingle(),
    supabase.from("vision_metrics").select("code, value, unit, kind").eq("analysis_id", id),
  ]);
  const ev = evalData as StoredEvaluation | null;
  const metrics = (metricsData ?? []) as { code: string; value: number | null; unit: string; kind: "measured" | "estimated" | "not_evaluable" }[];

  // Guía del golpe: la del entrenador si la ha personalizado; si no, la nuestra
  const base = video.stroke ? (await strokeGuides(supabase)).find((g) => g.stroke === video.stroke) : undefined;
  const { data: customRows } = video.stroke
    ? await supabase.rpc("vision_custom_guide", { p_player_id: video.user_id, p_stroke: video.stroke })
    : { data: null };
  const custom = ((customRows ?? []) as { coach_name: string; steps: unknown; positions: unknown; objective: string | null }[])[0] ?? null;
  const guide = base && custom ? { ...base, steps: custom.steps as typeof base.steps, positions: custom.positions as typeof base.positions, objective: custom.objective ?? base.objective } : base;
  const checks = guide ? checkPositions(guide.positions, metrics) : [];

  const lines: string[] = [];
  lines.push(`Golpe: ${guide?.name ?? video.stroke ?? "sin identificar"} · cámara: ${video.camera_view}`);
  if (guide?.objective) lines.push(`Objetivo del golpe: ${guide.objective}`);
  if (guide?.steps.length) lines.push(`Pasos del golpe (${custom ? `metodología del entrenador ${custom.coach_name}` : "nuestra metodología"}):\n${guide.steps.map((s, i) => `${i + 1}. ${s.title}${s.detail ? `: ${s.detail}` : ""}`).join("\n")}`);
  if (ev) {
    const rel = reliability(ev);
    lines.push(`Nota global: ${ev.overall ?? "no evaluable"}/10 · fiabilidad ${rel.pct}% (${rel.evaluated} de ${rel.total} parámetros medidos)`);
    const areas = ev.areas.filter((a) => !RETIRED_AREAS.includes(a.code) && a.score !== null);
    if (areas.length) lines.push(`Notas por área: ${areas.map((a) => `${a.name} ${a.score}/10`).join("; ")}`);
    // Mediciones calculadas del esqueleto (sin notas por rangos: no hay rangos validados todavía)
    const inds = (ev.indicators ?? []).filter((i) => i.value !== null && i.kind !== "not_evaluable");
    if (inds.length) lines.push(`Mediciones calculadas del esqueleto (los únicos números válidos): ${inds.map((i) => `${i.name} ${i.value} ${i.unit} (${i.kind === "measured" ? "medido" : "estimado"})`).join("; ")}`);
    if (ev.strengths.length) lines.push(`Puntos fuertes: ${ev.strengths.map((s) => s.label).join("; ")}`);
    if (ev.issues.length) lines.push(`A mejorar (por prioridad): ${ev.issues.map((s) => s.label).join("; ")}`);
  }
  const evaluated = checks.filter((c) => c.status === "ok" || c.status === "improve");
  if (evaluated.length) lines.push(`Posiciones comprobadas en el vídeo:\n${evaluated.map((c) => `- ${c.phase}: ${c.cue} → ${c.status === "ok" ? "bien" : "a mejorar"}${c.improve ? ` (cómo corregir según el entrenador: ${c.improve})` : ""}`).join("\n")}`);
  const pos = positionScore(checks);
  if (pos.score !== null) {
    lines.push(`Posición biomecánica (guía del golpe): ${pos.score}/10 (${pos.ok} bien, ${pos.improve} a mejorar).`);
    if (withPosition && ev) lines.push(`El jugador ha INCLUIDO la biomecánica en la nota: nota del golpe = ${strokeScore(ev.overall, pos.score, true)}/10 (60 % vídeo, 40 % posición). Usa esta nota.`);
  }
  const notEval = checks.filter((c) => c.status === "not_evaluable").length;
  if (notEval) lines.push(`${notEval} posiciones no se pudieron medir en este vídeo (no las valores).`);

  // Mediciones corporales del motor (solo valores medidos; su antigua nota matemática ya no cuenta)
  const { data: bioRow } = await supabase.from("vision_biomech_results").select("result").eq("analysis_id", id).maybeSingle();
  const bio = (bioRow?.result ?? null) as BiomechResult | null;
  if (bio) {
    const vars = bio.variables
      .filter((v) => v.kind !== "not_evaluable" && v.value !== null)
      .map((v) => `- ${v.code}: ${v.value}${v.unit} [${v.kind === "measured" ? "medido" : "estimado"}]`)
      .join("\n");
    if (vars) lines.push(`Mediciones corporales (proyección 2D):\n${vars}`);
  }

  // Análisis GNOHUB (manual biomecánico + guía de grabación): errores observados, causas, hipótesis y confianza
  // Lo que la IA vio al revisar el vídeo a cámara lenta (empuñadura, tronco, hombros, pala, cadena cinética, terminación)
  const visualText = savedOf("visual");
  const { visual, gno, points } = parseStoredReview(visualText);
  if (points) {
    lines.push(
      `EVALUACIÓN GNOHUB (puntos por apartado; la nota global es su suma):\n${POINTS_KEYS.map((k) => {
        const e = points.points[k];
        const v = points.total.byKey[k];
        return `- ${POINTS_NAMES[k]}: ${v === null ? "no evaluable" : `${v}/${POINTS_MAX[k]}`}${e ? ` — ${e.justification}` : ""}`;
      }).join("\n")}`,
    );
  }
  if (gno) {
    const errs = sortGnoErrors(gno.errors)
      .map((e, i) => `${i + 1}. [${e.phase ?? "—"} · influencia ${e.influence} · confianza ${Math.round(e.confidence * 100)} %] OBSERVADO: ${e.observed}${e.causes.length ? ` | POSIBLES CAUSAS: ${e.causes.join("; ")}` : ""}${e.hypothesis ? ` | HIPÓTESIS: ${e.hypothesis}` : ""}${e.correction ? ` | CORRECCIÓN: ${e.correction}` : ""}${e.exercise ? ` | EJERCICIO: ${e.exercise}` : ""}`)
      .join("\n");
    lines.push(
      `Análisis GNOHUB (referencia principal):\nLateralidad vista: ${gno.laterality === "left" ? "zurdo" : gno.laterality === "right" ? "diestro" : "—"} · captura ${gno.capture.quality}${gno.capture.optimal === false ? " (perspectiva no óptima)" : ""} · pelota visible: ${gno.ballVisible ? "sí" : "NO (no se valora el objetivo táctico)"}\nErrores por prioridad:\n${errs || "—"}\nPuntos fuertes: ${gno.strengths.map((x) => x.note).join("; ") || "—"}\nNo evaluable: ${gno.notEvaluable.join("; ") || "—"}`,
    );
  }
  if (visual && !points) {
    const items = VISUAL_ITEMS.map((c) => (visual.items[c] ? `- ${c}: ${visual.items[c]!.score ?? "no visible"}/10 · ${visual.items[c]!.note}` : null)).filter(Boolean);
    lines.push(
      `Revisión del vídeo a cámara lenta (técnica vista; es lo MÁS FIABLE para la técnica): nota visual ${visual.overall ?? "—"}/10${visual.hand ? ` · juega con la mano ${visual.hand === "left" ? "izquierda" : "derecha"} (según el vídeo)` : ""}\n${items.join("\n")}${visual.summary ? `\nResumen: ${visual.summary}` : ""}`,
    );
  }

  // Datos del jugador
  try {
    const p = await playerContext(supabase, video.user_id);
    // Sin la mano del perfil: en el vídeo puede jugar otra persona o con la otra mano; manda lo que se ve
    lines.push(`Jugador: nivel ${p.level.toFixed(2)}${p.age ? `, ${p.age} años` : ""}`);
  } catch {
    /* sin datos del jugador */
  }
  const coach = await coachMethodology(supabase, video.user_id).catch(() => null);

  // El vídeo (vista general + golpe a cámara lenta); en análisis antiguos, la foto del impacto
  const content: Exclude<AiContent, string> = [];
  const sheets = await videoSheets(supabase, (analysis.keyframes_path as string | null) ?? null);
  for (const sh of sheets) content.push({ type: "image", data: sh.data, path: sh.path });
  if (!sheets.length && analysis.impact_frame_path) {
    const { data: blob } = await supabase.storage.from("vision-frames").download(analysis.impact_frame_path as string);
    if (blob && blob.size < 1_800_000) {
      const b64 = Buffer.from(await blob.arrayBuffer()).toString("base64");
      content.push({ type: "image", data: b64, path: analysis.impact_frame_path as string });
    }
  }
  const complement = savedOf("complement");
  content.push({
    type: "text",
    text:
      `${
        sheets.length
          ? "Las imágenes son el VÍDEO del golpe en hojas de 12 fotogramas en orden (izquierda a derecha, arriba abajo): la 1.ª es el vídeo completo; las siguientes, el golpe a cámara lenta (cada 1/18 s, tiempo respecto al impacto, «IMPACTO» en verde). Míralo como un vídeo a cámara lenta: preparación, pasos, golpeo y terminación. "
          : content.length
            ? "La imagen es el fotograma del momento del impacto. "
            : "No hay imágenes del golpe. "
      }` +
      `Datos medidos por el análisis de vídeo:\n${lines.join("\n")}\n\n` +
      (mode === "complement"
        ? "Completa el análisis de mi golpe."
        : `${complement ? `Complemento de la IA ya mostrado en el informe:\n${complement}\n\n` : ""}${mode === "intro" ? "Resúmeme este golpe y pregúntame qué quiero aprender." : "Resúmeme el análisis de mi golpe."}`),
  });

  // Siempre puntos fuertes y puntos a mejorar
  const STRENGTHS_AND_ISSUES =
    "Incluye SIEMPRE un apartado «**Puntos fuertes**» y otro «**Puntos a mejorar**», con al menos un punto cada uno. Si los datos medidos no muestran ningún punto fuerte claro, nombra lo mejor valorado y di que todavía no llega a punto fuerte. Lo que solo sea estimado, preséntalo como orientativo.";
  const task =
    mode === "intro"
      ? [
          "Tarea: el jugador acaba de abrir el chat «¿Qué quieres aprender hoy?» desde este análisis. Escribe un RESUMEN de SU golpe de unas 10 líneas, concreto (nada genérico), con EXACTAMENTE este formato:",
          "**Tu {golpe}: {nota}/10** (fiabilidad {X} %) — una frase que diga qué significa esa nota.",
          "**Puntos fuertes**",
          "• 1-2 viñetas cortas",
          "**Puntos a mejorar**",
          "• 2-3 viñetas cortas, cada una diciendo en qué momento pasa (antes, al golpear o al terminar) y qué se ve en el vídeo",
          "**¿Qué quieres aprender hoy?** + una pregunta directa y 3 opciones numeradas (1., 2., 3.) sacadas de los puntos a mejorar.",
          "Sin títulos con #, sin introducciones ni despedidas. Usa la nota global indicada (o la que incluye la biomecánica si se indica).",
        ].join("\n")
      : mode === "summary"
        ? "Tarea: RESUMIR el análisis ya hecho en 5-8 viñetas muy breves: la nota y qué significa, los puntos fuertes, los puntos a mejorar (1-3), el ejercicio clave y el siguiente objetivo. Nada nuevo que no esté en los datos o en el complemento."
        : [
            "Tarea: COMPLETAR el análisis (el jugador ya ve las notas). Es lo PRIMERO que lee: tiene que poder leerse en 45 segundos. Máximo unas 150-200 palabras; solo te extiendes si de verdad hace falta.",
            "Formato EXACTO:",
            "**En resumen:** 1-2 frases: qué tal es el golpe y cuál es el error principal.",
            "**Dónde fallas y cómo mejorarlo** (1-3 puntos, el más importante primero). Cada punto en 2-3 líneas: empieza por el MOMENTO del golpe con su nombre (en la espera, al acercarte a la bola, en el armado, justo antes del impacto, en el impacto, en la terminación, en la recuperación), qué pasa, por qué es un problema y cómo corregirlo.",
            "**Lo que haces bien:** 1-2 viñetas cortas.",
            "**Ejercicio clave:** 1 ejercicio concreto (con series o tiempo).",
            "Nombra los momentos, NO uses rangos de tiempo para situarlos (mal: «de -1,10 a -0,88 s»; bien: «en la espera»). Un tiempo solo como detalle si ayuda.",
          ].join("\n");
  const system = [
    "Eres el entrenador virtual de GNOHUB Vision (pádel). Hablas al jugador sobre el análisis de su golpe, en español, cercano, claro y práctico.",
    "Usa SOLO los datos medidos, la revisión del vídeo y lo que se ve en las imágenes. No inventes medidas, ángulos ni notas. Si algo no se pudo medir ni se ve, no lo valores. Si las imágenes no dejan ver algo con claridad, dilo.",
    "Si la revisión del vídeo y los números del esqueleto no coinciden en técnica (empuñadura, hombros, pala, cadena cinética, terminación), manda lo que se ve en el vídeo.",
    task,
    STRENGTHS_AND_ISSUES,
    "Sé exigente: un 9–10 es de profesional, casi perfecto; no infles la valoración.",
    "La EVALUACIÓN GNOHUB (puntos por apartado y su justificación) es la valoración oficial: no la cambies ni inventes otras notas. Las mediciones corporales están medidas: no inventes otros números; distingue siempre lo MEDIDO, lo ESTIMADO, la INTERPRETACIÓN del vídeo y lo NO EVALUABLE.",
    "Sigue el análisis GNOHUB: distingue el ERROR OBSERVADO de sus POSIBLES CAUSAS y de las HIPÓTESIS, y di la confianza cuando sea baja. No inventes ángulos, velocidades, fuerzas ni medidas (solo valen los números calculados que se te dan) ni uses rangos biomecánicos como referencia universal. No digas que se cumple el objetivo táctico si no se ha visto la pelota. No valores lo que es no evaluable.",
    "Mano de la pala: la que se ve en el vídeo (puede ser diestro o zurdo); no supongas la del perfil.",
    "Al situar algo en el golpe, nombra el momento (en la espera, al acercarte a la bola, en el armado, en el impacto, en la terminación…), no rangos de tiempo.",
    "Claro y conciso: dónde falla, por qué y cómo mejorarlo. Sin introducciones ni relleno.",
    "Prioridad: la metodología del entrenador (si la hay) y después nuestra metodología; tu conocimiento solo como complemento.",
    NAMING,
    "No des diagnósticos médicos. Usa listas cortas y negritas solo en lo importante.",
    coach ? `Metodología del entrenador «${coach.name}»:\n${coach.text}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const model = aiConfig()!.model;
  const stream = await aiStream({
    system,
    messages: [{ role: "user", content }],
    webSearch: false,
    maxTokens: 4000,
    status: "thinking",
    effort: "low",
    log: { supabase, userId: user.id, task: `analysis_${kind}`, analysisId: id, debug: { frames: sheets.length * 12 } },
    onDone: async (text) => {
      // El del chat no se guarda: se rehace cada vez con los datos al día
      if (kind !== "intro") await supabase.from("ai_analysis_reviews").insert({ analysis_id: id, kind, content: text.slice(0, 20000), model });
    },
  });
  if (!stream) return Response.json({ error: "ai_offline" }, { status: 503 });
  return new Response(stream, { headers: streamHeaders });
}

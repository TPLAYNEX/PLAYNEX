import { EVAL_SCHEMA, EVAL_SCHEMA_V2, EVAL_SCHEMA_V2_ESSENTIAL, toStoredReview, toStoredReviewEssential, toStoredReviewV2, type OpenAiEval, type OpenAiEvalEssential, type OpenAiEvalV2 } from "@playnex/core";
import { aiBackgroundCreate, aiBackgroundDelete, aiBackgroundGet, aiChatStream, aiConfig, cacheWriteOf, costOf, logCall, type AiContent, type Usage } from "@/lib/ai-openai";
import { getPlatformRole, getUser } from "@/lib/auth";
import { analysisChatContext, gnohubMemory, playerMemory } from "@/lib/chat-context";
import { buildLabRequest, labBudget, layoutText, loadFrameset, parseConfig, saveFrameset, spendPermission, strokeReservation } from "@/lib/lab";
import { priceOf } from "@/lib/ai-openai";

/**
 * Laboratorio de calibración (SOLO administración; permisos comprobados en el servidor y por RLS).
 *   POST {action:"estimate"} → coste estimado y presupuesto (no gasta nada)
 *   POST {action:"run"}      → lanza evaluaciones (requiere confirmed:true y presupuesto)
 *   POST {action:"chat"}     → prueba un chat (requiere confirmed:true y presupuesto)
 *   GET  ?id=…               → estado de una prueba; si OpenAI terminó, guarda el resultado
 * Nunca escribe en las evaluaciones de los jugadores: todo va a vision_lab_runs (y ai_calls).
 */
const UUID = /^[0-9a-f-]{36}$/i;
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });

async function staff() {
  const { supabase, user } = await getUser();
  if (!user) return null;
  const role = await getPlatformRole(supabase, user.id).catch(() => null);
  return role ? { supabase, user } : null;
}

type Img = { data: string; label: string; w: number; h: number };

export async function POST(req: Request) {
  const s = await staff();
  if (!s) return json({ error: "forbidden" }, 403);
  const { supabase, user } = s;
  if (!aiConfig()) return json({ error: "ai_offline" }, 503);
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    analysisId?: string;
    config?: unknown;
    images?: Img[];
    sizes?: { w: number; h: number }[];
    confirmed?: boolean;
    idempotencyKey?: string;
    question?: string;
    chatKind?: "chat_analysis" | "chat_general";
  } | null;
  const analysisId = body?.analysisId ?? "";
  if (!UUID.test(analysisId)) return json({ error: "bad_request" }, 400);
  const budget = await labBudget(supabase);

  if (body?.action === "chat") {
    const question = String(body.question ?? "").trim().slice(0, 2000);
    const kind = body.chatKind === "chat_general" ? "chat_general" : "chat_analysis";
    if (question.length < 5) return json({ error: "bad_request" }, 400);
    const { data: an } = await supabase.from("vision_analyses").select("id, user_id, keyframes_path, contact_t, vision_videos(stroke, laterality, perspective_deg)").eq("id", analysisId).maybeSingle();
    if (!an) return json({ error: "notFound" }, 404);
    const vid = an.vision_videos as unknown as { stroke: string; laterality: string | null; perspective_deg: number | null };
    const ref = { id: an.id, user_id: an.user_id, keyframes_path: an.keyframes_path, contact_t: an.contact_t === null ? null : Number(an.contact_t), stroke: vid.stroke, laterality: vid.laterality, perspective: vid.perspective_deg };
    const ctx = kind === "chat_analysis" ? await analysisChatContext(supabase, ref, question, false) : null;
    const memo = await gnohubMemory(supabase, question, kind === "chat_analysis" ? vid.stroke : null);
    const player = kind === "chat_analysis" ? await playerMemory(supabase, an.user_id) : [];
    const chatModel = aiConfig("chat")!.model;
    const inTok = Math.round(((ctx?.context.length ?? 0) + memo.knowledge.reduce((a, k) => a + k.body.length, 0) + memo.instructions.length + player.join("").length + 4000) / 3.6);
    const estimate = (inTok * priceOf(chatModel).input + 2500 * priceOf(chatModel).output) / 1_000_000;
    if (!body.confirmed) return json({ estimate, budget, inTok, outTok: 2500, images: ctx?.images.length ?? 0 });
    // Ningún gasto sin permiso explícito y vigente de José
    const perm = await spendPermission(supabase);
    if (!perm.ok) return json({ error: "spend_not_authorized", reason: perm.reason }, 403);
    if (estimate > budget.remaining || estimate > perm.maxUsd) return json({ error: "budget", estimate, budget }, 402);
    const key = String(body.idempotencyKey ?? "");
    if (!/^[a-z0-9-]{8,80}$/i.test(key)) return json({ error: "bad_request" }, 400);
    const { data: run, error } = await supabase
      .from("vision_lab_runs")
      .insert({ analysis_id: analysisId, kind, idempotency_key: key, config: { question, model: chatModel }, estimate_usd: estimate, created_by: user.id })
      .select("id")
      .single();
    if (error || !run) return json({ error: "duplicate" }, 409);
    const t0 = Date.now();
    const stream = await aiChatStream(
      { message: question, history: [], instructions: memo.instructions, knowledge: memo.knowledge, coach: null, player: player.join("\n"), web: "off", analysis: ctx },
      { supabase, userId: user.id, task: "lab_chat", analysisId, debug: { lab_run: run.id } },
    );
    if (!stream) {
      await supabase.from("vision_lab_runs").update({ status: "failed", error: "sin respuesta" }).eq("id", run.id);
      return json({ error: "ai_offline" }, 503);
    }
    const reader = stream.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let text = "";
    let ttft: number | null = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (/^event: token$/m.test(block)) {
          ttft ??= Date.now() - t0;
          try {
            text += JSON.parse(/^data: (.*)$/m.exec(block)![1]!);
          } catch {
            /* bloque incompleto */
          }
        }
      }
    }
    // Coste real: el registro de esta llamada en ai_calls
    await new Promise((r) => setTimeout(r, 800));
    const { data: call } = await supabase.from("ai_calls").select("cost_usd, input_tokens, cached_tokens, output_tokens, reasoning_tokens").eq("task", "lab_chat").contains("request", { lab_run: run.id }).maybeSingle();
    await supabase
      .from("vision_lab_runs")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        latency_ms: Date.now() - t0,
        cost_usd: Number(call?.cost_usd ?? estimate),
        usage: { input: call?.input_tokens ?? null, cached: call?.cached_tokens ?? null, output: call?.output_tokens ?? null, reasoning: call?.reasoning_tokens ?? null, ttft_ms: ttft, images: ctx?.images.length ?? 0 },
        answer: text.slice(0, 60000),
      })
      .eq("id", run.id);
    return json({ id: run.id, answer: text, ms: Date.now() - t0, ttft, cost: Number(call?.cost_usd ?? estimate), images: ctx?.images.length ?? 0 });
  }

  const cfg = parseConfig(body?.config);
  if (!cfg) return json({ error: "bad_config" }, 400);
  // Fotogramas: nuevos del vídeo, o EXACTAMENTE los de una prueba anterior (frameset)
  const fs = cfg.source === "frameset" ? await loadFrameset(supabase, cfg.frameset!, analysisId) : null;
  if (cfg.source === "frameset" && !fs) return json({ error: "notFound" }, 404);
  const images = fs ? fs.images : cfg.source === "video" ? (body?.images ?? []).filter((i) => typeof i.data === "string" && i.data.length < 3_000_000).slice(0, 30) : [];
  const sizes = cfg.source === "stored" ? "stored" : fs || body?.action !== "estimate" ? images.map((i) => ({ w: i.w, h: i.h })) : (body?.sizes ?? []);
  const layoutCfg = fs ? { source: "video" as const, grouping: fs.settings.grouping, resolution: fs.settings.resolution } : cfg;
  const built = await buildLabRequest(supabase, analysisId, cfg, sizes as never);
  if (!built) return json({ error: "notFound" }, 404);

  // Peor caso del golpe completo, calculado ANTES de cualquier llamada (gratis)
  const reservation = strokeReservation(cfg.model, built);
  if (body?.action === "estimate" || !body?.confirmed) {
    return json({ reservation, estimate: built.estimate, probable: built.probable, perRun: built.estimate / cfg.repetitions, cold: built.cold, warm: built.warm, inTok: built.inTok, fixedTok: built.fixedTok, variableTok: built.variableTok, outTok: built.outTok, outMeasured: built.outMeasured, priceKnown: built.priceKnown, budget, model: cfg.model });
  }
  if (body.action !== "run") return json({ error: "bad_request" }, 400);
  // 1) Permiso explícito y vigente de José; 2) tarifa conocida y peor caso ≤ 0,30 USD por golpe;
  // 3) peor caso de todas las repeticiones dentro del presupuesto de la sesión y del permiso
  const perm = await spendPermission(supabase);
  if (!perm.ok) return json({ error: "spend_not_authorized", reason: perm.reason }, 403);
  if (!reservation.ok) return json({ error: reservation.reason === "unknown_price" ? "unknown_price" : "over_stroke_cap", reservation }, 402);
  const reserved = reservation.worstUsd * cfg.repetitions;
  if (reserved > cfg.maxUsd) return json({ error: "over_test_budget", estimate: reserved, max: cfg.maxUsd }, 402);
  if (reserved > budget.remaining || reserved > perm.maxUsd) return json({ error: "budget", estimate: reserved, budget }, 402);
  if (cfg.source !== "stored" && !images.length) return json({ error: "no_images" }, 400);
  // Se guardan los fotogramas nuevos para repetir la prueba con otras configuraciones
  const frameset = fs ? { id: fs.id, sha256: fs.sha256 } : cfg.source === "video" ? await saveFrameset(supabase, analysisId, images, { frames: cfg.frames, resolution: cfg.resolution, grouping: cfg.grouping }) : null;
  const key = String(body.idempotencyKey ?? "");
  if (!/^[a-z0-9-]{8,80}$/i.test(key)) return json({ error: "bad_request" }, 400);

  const content: AiContent = [
    ...(cfg.source === "stored" ? built.stored : images.map((i) => ({ type: "image" as const, data: i.data, path: `lab:${i.label}` }))),
    { type: "text", text: `${layoutText(layoutCfg)}\n\n${built.text}` },
  ];
  const runCfg = {
    ...cfg,
    ...(fs ? { frames: fs.settings.frames, resolution: fs.settings.resolution, grouping: fs.settings.grouping } : {}),
    frameset: frameset?.id ?? null,
    images_sha256: frameset?.sha256 ?? null,
    frames_sent: cfg.source === "stored" ? built.stored.length * 12 : (fs?.settings.frames ?? cfg.frames),
    images: cfg.source === "stored" ? built.stored.length : images.length,
    sizes: cfg.source === "stored" ? "stored" : images.map((i) => `${i.w}×${i.h}`),
  };
  const ids: string[] = [];
  for (let r = 0; r < cfg.repetitions; r++) {
    const { data: run, error } = await supabase
      .from("vision_lab_runs")
      .insert({ analysis_id: analysisId, kind: "eval", idempotency_key: `${key}-${r + 1}`, config: { ...runCfg, repetition: r + 1, reservation }, estimate_usd: reservation.worstUsd, created_by: user.id })
      .select("id")
      .single();
    if (error || !run) continue; // ya existía (doble pulsación): no se vuelve a cobrar
    const created = await aiBackgroundCreate({
      system: built.req.system,
      stroke: built.req.stroke,
      content,
      // Salida máxima = la reservada (incluye el razonamiento): nunca más de lo que cabe en el límite
      maxTokens: reservation.calls[0]!.maxOutput,
      effort: cfg.effort,
      schema:
        cfg.version === "v1"
          ? { name: "gnohub_stroke_evaluation", schema: EVAL_SCHEMA }
          : cfg.variant === "essential"
            ? { name: "gnohub_stroke_evaluation_v2_essential", schema: EVAL_SCHEMA_V2_ESSENTIAL }
            : { name: "gnohub_stroke_evaluation_v2", schema: EVAL_SCHEMA_V2 },
      cacheKey: `gnohub-vision-review-${cfg.version}${cfg.variant === "essential" ? "-essential" : ""}`,
      model: cfg.model,
    });
    if (!created.ok) {
      await supabase.from("vision_lab_runs").update({ status: "failed", error: `${created.status} ${created.code}: ${created.message}`.slice(0, 1000) }).eq("id", run.id);
      continue;
    }
    await supabase.from("vision_lab_runs").update({ openai_response_id: created.id, config: { ...runCfg, repetition: r + 1, cache_mode: created.cacheMode } }).eq("id", run.id);
    ids.push(run.id);
    // Guardamos lo enviado (sin imágenes) para el Debug Lab
    await logCall(
      { supabase, userId: user.id, task: "lab_request", analysisId, debug: {} },
      { model: cfg.model, status: "ok", usage: null, images: 0, latency: 0, request: { ...built.req.debug, lab_run: run.id, layout: layoutText(layoutCfg), config: cfg, frameset: frameset?.id ?? null, cache_mode: created.cacheMode }, response: null },
    );
  }
  return json({ ids, estimate: built.estimate, frameset: frameset?.id ?? null });
}

export async function GET(req: Request) {
  const s = await staff();
  if (!s) return json({ error: "forbidden" }, 403);
  const { supabase, user } = s;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return json({ error: "bad_request" }, 400);
  const { data: run } = await supabase.from("vision_lab_runs").select("id, analysis_id, status, openai_response_id, config, created_at").eq("id", id).maybeSingle();
  if (!run) return json({ error: "notFound" }, 404);
  if (run.status !== "running" || !run.openai_response_id) return json({ status: run.status });
  const st = await aiBackgroundGet(run.openai_response_id);
  if (st.state === "pending") return json({ status: "running", elapsed: Date.now() - Date.parse(run.created_at) });
  const cfg = run.config as { version: "v1" | "v2"; model: string; variant?: "full" | "essential" };
  if (st.state === "failed") {
    const cost = Math.round(costOf(cfg.model, st.usage) * 1e6) / 1e6;
    await supabase.from("vision_lab_runs").update({ status: "failed", error: `${st.code}: ${st.message}`.slice(0, 1000), cost_usd: cost }).eq("id", id).eq("status", "running");
    await aiBackgroundDelete(run.openai_response_id);
    return json({ status: "failed", error: st.message });
  }
  const { data: claimed } = await supabase.from("vision_lab_runs").update({ status: "finishing" }).eq("id", id).eq("status", "running").select("id");
  if (!claimed?.length) return json({ status: "finishing" });
  const usage = st.usage as Usage | null;
  const cost = Math.round(costOf(st.model, usage) * 1e6) / 1e6;
  const latency = st.createdAt && st.completedAt ? (st.completedAt - st.createdAt) * 1000 : Date.now() - Date.parse(run.created_at);
  let result: unknown;
  try {
    result = cfg.version === "v1" ? toStoredReview(st.json as OpenAiEval) : cfg.variant === "essential" ? toStoredReviewEssential(st.json as OpenAiEvalEssential) : toStoredReviewV2(st.json as OpenAiEvalV2);
  } catch {
    result = null;
  }
  await supabase
    .from("vision_lab_runs")
    .update({
      status: result ? "completed" : "failed",
      error: result ? null : "respuesta no válida",
      completed_at: new Date().toISOString(),
      latency_ms: latency,
      cost_usd: cost,
      usage: { input: usage?.input_tokens ?? 0, cached: usage?.input_tokens_details?.cached_tokens ?? 0, cache_write: cacheWriteOf(usage), output: usage?.output_tokens ?? 0, reasoning: usage?.output_tokens_details?.reasoning_tokens ?? 0, model: st.model },
      result: result ? { stored: result, raw: st.json } : null,
    })
    .eq("id", id);
  await logCall({ supabase, userId: user.id, task: "lab_eval", analysisId: run.analysis_id, debug: {} }, { model: st.model, status: "ok", usage, images: 0, latency, request: { lab_run: id }, response: null });
  await aiBackgroundDelete(run.openai_response_id);
  return json({ status: result ? "completed" : "failed" });
}

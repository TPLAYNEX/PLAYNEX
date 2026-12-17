import type { Metric } from "@playnex/core";
import { aiConfig } from "@/lib/ai-openai";
import { getUser } from "@/lib/auth";
import { coachMethodology, strokeGuides } from "@/lib/vision";
import { visualReview } from "@/lib/vision-visual";

/**
 * GNOHUB (OpenAI) evalúa el vídeo de un análisis recién guardado (vista general + cámara lenta) y guarda la
 * revisión (kind «visual»). Puede tardar más de un minuto: Cloudflare corta a los 100 s si no llega
 * nada, así que la respuesta va enviando una señal cada pocos segundos hasta terminar.
 * Después, el navegador llama a finishAnalysis, que hace la evaluación con esta revisión.
 */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return new Response("unauthorized", { status: 401 });
  if (!aiConfig()) return new Response("disabled", { status: 503 });
  const body = (await req.json().catch(() => null)) as { analysisId?: string; metrics?: Metric[] } | null;
  const id = body?.analysisId ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("bad request", { status: 400 });

  const { data: analysis } = await supabase
    .from("vision_analyses")
    .select("id, keyframes_path, vision_videos(stroke, camera_view, laterality, perspective_deg)")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!analysis?.keyframes_path) return new Response("not found", { status: 404 });
  const { data: done } = await supabase.from("ai_analysis_reviews").select("analysis_id").eq("analysis_id", id).eq("kind", "visual").maybeSingle();

  const vid = analysis.vision_videos as unknown as { stroke: string | null; camera_view: string | null; laterality: "right" | "left" | null; perspective_deg: number | null } | null;
  const stroke = vid?.stroke ?? "";
  const metrics = (Array.isArray(body?.metrics) ? body!.metrics : [])
    .filter((m) => m && typeof m.code === "string" && /^[a-z0-9_]{2,60}$/.test(m.code) && Number.isFinite(Number(m.value)) && m.kind !== "not_evaluable" && !m.code.startsWith("ai_"))
    .slice(0, 80)
    .map((m) => ({ code: m.code, value: Number(m.value), unit: String(m.unit ?? "").slice(0, 10), kind: m.kind, confidence: Number(m.confidence) || 0, frames: Number(m.frames) || 0 }));

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (s: string) => {
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          /* el navegador se ha ido */
        }
      };
      send("event: status\ndata: \"reviewing\"\n\n");
      const ping = setInterval(() => send(": ping\n\n"), 8000);
      let ok = Boolean(done);
      if (!done) {
        try {
          const guide = (await strokeGuides(supabase)).find((g) => g.stroke === stroke) ?? null;
          const coach = await coachMethodology(supabase, user.id).catch(() => null);
          const review = await visualReview(supabase, {
            userId: user.id,
            analysisId: id,
            keyframesPath: analysis.keyframes_path as string,
            stroke,
            strokeName: guide?.name ?? stroke.replace(/_/g, " "),
            guide,
            coachText: coach?.text ?? null,
            metrics,
            perspectiveDeg: vid?.perspective_deg ?? null,
            laterality: vid?.laterality ?? null,
            view: vid?.camera_view ?? null,
          });
          if (review) {
            const { model, ...content } = review;
            const { error } = await supabase
              .from("ai_analysis_reviews")
              .insert({ analysis_id: id, kind: "visual", content: JSON.stringify(content), model });
            ok = !error;
          }
        } catch (e) {
          console.error("visual_review", e);
        }
      }
      clearInterval(ping);
      send(`event: done\ndata: ${JSON.stringify({ ok })}\n\n`);
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform" } });
}

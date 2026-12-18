/**
 * GNOHUB V3 · transporte a la API Responses de OpenAI (laboratorio). `fetch` y la clave se inyectan
 * desde el servidor; aquí no se lee ningún secreto ni se registra ninguno.
 *  - countInputTokens: POST /responses/input_tokens con la MISMA petición (recuento del proveedor).
 *    PENDIENTE DE VERIFICAR en un entorno autorizado que existe para el modelo y que es gratuito; si
 *    falla o responde algo inesperado, se lanza error y el adaptador BLOQUEA (no se envía nada).
 *  - create: POST /responses con caché explícita SIN puntos de corte (sin escrituras), store:false, imágenes en detalle alto y salida
 *    máxima fijada. Llamada síncrona con tiempo límite.
 * Cobro de errores (prudente): solo se marca NO cobrado un rechazo HTTP previo al proceso (400, 401,
 * 403, 404, 409, 413, 415, 422, 429). Errores de red, tiempo agotado, 5xx o respuestas raras se tratan
 * como COBRADOS: el adaptador los apunta por su peor caso y detiene el golpe (sin reintento de pago).
 * Los mensajes de error solo llevan el código HTTP y el código de error de OpenAI, nunca cabeceras ni la clave.
 */
import type { V3Request, V3Response, V3Transport } from "./v3-openai";

const NOT_BILLED = new Set([400, 401, 403, 404, 409, 413, 415, 422, 429]);
type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;

export class TransportError extends Error {
  readonly billed: boolean;
  constructor(message: string, billed: boolean) {
    super(message);
    this.billed = billed;
  }
}

/** Cuerpo de la petición a la API Responses (sin caché explícita ni datos del jugador). */
export function responsesBody(r: V3Request): Record<string, unknown> {
  const content = [...r.text.map((text) => ({ type: "input_text", text })), ...r.images.map((i) => ({ type: "input_image", image_url: i.dataUrl, detail: "high" }))];
  return {
    model: r.model,
    instructions: r.instructions,
    input: [{ role: "user", content }],
    max_output_tokens: r.maxOutputTokens,
    store: false,
    // Caché explícita SIN puntos de corte: según OpenAI, no usa la caché ni crea escrituras (sin recargo de 1,25×)
    prompt_cache_options: { mode: "explicit" },
    ...(r.schema ? { text: { format: { type: "json_schema", name: r.schema.name, schema: r.schema.schema, strict: true } } } : {}),
  };
}

/**
 * Parámetros que ADMITE el recuento (referencia oficial de POST /responses/input_tokens): conversation,
 * input, instructions, model, parallel_tool_calls, personality, previous_response_id, reasoning, text,
 * tool_choice, tools, truncation. Solo esos se envían: los propios de la creación (max_output_tokens,
 * store, prompt_cache_options) no cambian los tokens de entrada y el recuento los rechaza.
 */
export const COUNT_PARAMS = ["conversation", "input", "instructions", "model", "parallel_tool_calls", "personality", "previous_response_id", "reasoning", "text", "tool_choice", "tools", "truncation"] as const;
export function countBody(r: V3Request): Record<string, unknown> {
  const full = responsesBody(r);
  return Object.fromEntries(Object.entries(full).filter(([k]) => (COUNT_PARAMS as readonly string[]).includes(k)));
}

const safeCode = (j: unknown) => {
  const c = (j as { error?: { code?: unknown; type?: unknown } } | null)?.error;
  const v = typeof c?.code === "string" ? c.code : typeof c?.type === "string" ? c.type : "";
  return /^[a-z0-9_.-]{1,60}$/i.test(v) ? v : "";
};

export function openaiResponsesTransport(o: { fetch: Fetch; apiKey: () => string | null | undefined; baseUrl?: string; timeoutMs?: number }): V3Transport {
  const base = (o.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  async function post(path: string, body: Record<string, unknown>, billedOnFailure: boolean): Promise<unknown> {
    const key = o.apiKey();
    if (!key) throw new TransportError("sin clave del servidor", false);
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await o.fetch(`${base}${path}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(o.timeoutMs ?? 170_000) });
    } catch (e) {
      const timeout = (e as { name?: string }).name === "TimeoutError" || (e as { name?: string }).name === "AbortError";
      throw new TransportError(timeout ? "tiempo agotado" : "error de red", billedOnFailure);
    }
    const j = await res.json().catch(() => null);
    if (!res.ok) throw new TransportError(`HTTP ${res.status}${safeCode(j) ? ` ${safeCode(j)}` : ""}`, billedOnFailure && !NOT_BILLED.has(res.status));
    return j;
  }
  return {
    async countInputTokens(r) {
      // El recuento no genera respuesta del modelo: un fallo aquí nunca se considera gasto (el adaptador bloquea)
      const j = (await post("/responses/input_tokens", countBody(r), false)) as { input_tokens?: unknown };
      const n = Number(j?.input_tokens);
      if (!Number.isInteger(n) || n <= 0) throw new TransportError("recuento no válido", false);
      return n;
    },
    async create(r): Promise<V3Response> {
      const j = (await post("/responses", responsesBody(r), true)) as {
        status?: string;
        output?: { type?: string; content?: { type?: string; text?: string }[] }[];
        usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number; cache_write_tokens_details?: { ttl_30m_tokens?: number; ttl_12h_tokens?: number } } };
      } | null;
      const u = j?.usage;
      if (!j || !u || typeof u.input_tokens !== "number" || typeof u.output_tokens !== "number") throw new TransportError("respuesta sin consumo", true);
      const text = (j.output ?? []).flatMap((it) => (it.type === "message" ? (it.content ?? []) : [])).filter((c) => c.type === "output_text").map((c) => c.text ?? "").join("");
      return {
        status: j.status === "completed" ? "completed" : "incomplete",
        text,
        usage: { input: u.input_tokens, cached: u.input_tokens_details?.cached_tokens ?? 0, cacheWrite: u.input_tokens_details?.cache_write_tokens ?? 0, cacheWrite12h: u.input_tokens_details?.cache_write_tokens_details?.ttl_12h_tokens ?? 0, output: u.output_tokens },
      };
    },
  };
}

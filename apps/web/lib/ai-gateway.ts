import "server-only";

/**
 * Conexión con el servidor de IA propio de PuntoLab (Ollama + Qwen, SearXNG, Crawl4AI, Mem0).
 * Sin AI_GATEWAY_URL / AI_GATEWAY_TOKEN la IA está «apagada» y el chat responde con la memoria.
 */
export function aiGateway(): { url: string; token: string } | null {
  const url = process.env.AI_GATEWAY_URL?.replace(/\/+$/, "");
  const token = process.env.AI_GATEWAY_TOKEN;
  return url && token ? { url, token } : null;
}

export async function gatewayFetch(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<Response | null> {
  const gw = aiGateway();
  if (!gw) return null;
  return fetch(`${gw.url}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), authorization: `Bearer ${gw.token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => null);
}

export type { AiSource } from "./ai-types";

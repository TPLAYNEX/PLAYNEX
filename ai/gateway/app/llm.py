"""Ollama + Qwen: respuestas en directo y vectores (embeddings)."""
from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from . import config

client = httpx.AsyncClient(timeout=httpx.Timeout(600, connect=10))


async def embed(texts: list[str]) -> list[list[float]]:
    out: list[list[float]] = []
    for i in range(0, len(texts), 16):
        r = await client.post(
            f"{config.OLLAMA_URL}/api/embed",
            json={"model": config.EMBED_MODEL, "input": texts[i : i + 16]},
        )
        r.raise_for_status()
        out.extend(r.json()["embeddings"])
    # Por si el modelo devuelve más dimensiones de las de la tabla
    return [v[: config.EMBED_DIMS] for v in out]


async def chat_stream(messages: list[dict], temperature: float = 0.4) -> AsyncIterator[str]:
    """Devuelve el texto según lo va generando Qwen (sin la parte de «pensar»)."""
    async with client.stream(
        "POST",
        f"{config.OLLAMA_URL}/api/chat",
        json={
            "model": config.CHAT_MODEL,
            "messages": messages,
            "stream": True,
            "think": False,
            "options": {"temperature": temperature, "num_ctx": config.NUM_CTX},
        },
    ) as r:
        r.raise_for_status()
        async for line in r.aiter_lines():
            if not line:
                continue
            data = json.loads(line)
            piece = (data.get("message") or {}).get("content") or ""
            if piece:
                yield piece
            if data.get("done"):
                break


async def complete(messages: list[dict], temperature: float = 0.2) -> str:
    parts = [p async for p in chat_stream(messages, temperature)]
    return "".join(parts).strip()


async def health() -> dict:
    try:
        r = await client.get(f"{config.OLLAMA_URL}/api/tags", timeout=5)
        names = [m["name"] for m in r.json().get("models", [])]
        return {"ok": True, "models": names, "chat_model": config.CHAT_MODEL, "chat_ready": any(n.startswith(config.CHAT_MODEL) for n in names)}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)[:200]}

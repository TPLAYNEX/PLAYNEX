"""Mem0: memoria persistente y separada de cada usuario (en su propia base de datos)."""
from __future__ import annotations

import asyncio
import logging

from . import config

log = logging.getLogger("playnex.memory")
_mem = None


def _memory():
    global _mem
    if _mem is None:
        from mem0 import Memory  # import tardío: tarda en cargar

        _mem = Memory.from_config(
            {
                "llm": {"provider": "ollama", "config": {"model": config.CHAT_MODEL, "ollama_base_url": config.OLLAMA_URL, "temperature": 0.1, "max_tokens": 1200}},
                "embedder": {"provider": "ollama", "config": {"model": config.EMBED_MODEL, "ollama_base_url": config.OLLAMA_URL, "embedding_dims": config.EMBED_DIMS}},
                "vector_store": {
                    "provider": "pgvector",
                    "config": {"connection_string": config.MEMORY_DB_URL, "collection_name": "playnex_user_memories", "embedding_model_dims": config.EMBED_DIMS},
                },
                "history_db_path": config.MEMORY_HISTORY,
            }
        )
    return _mem


def _texts(res) -> list[str]:
    items = res.get("results", res) if isinstance(res, dict) else res
    return [x.get("memory", "") for x in (items or []) if isinstance(x, dict) and x.get("memory")]


async def search(user_id: str, query: str, k: int = 6) -> list[str]:
    try:
        res = await asyncio.to_thread(lambda: _memory().search(query, filters={"user_id": user_id}, top_k=k))
        return _texts(res)
    except Exception as e:  # noqa: BLE001
        log.warning("mem0 search: %s", e)
        return []


async def add(user_id: str, messages: list[dict], infer: bool = True) -> bool:
    try:
        await asyncio.to_thread(lambda: _memory().add(messages, user_id=user_id, infer=infer))
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("mem0 add: %s", e)
        return False


async def all_for(user_id: str) -> list[str]:
    try:
        res = await asyncio.to_thread(lambda: _memory().get_all(filters={"user_id": user_id}, top_k=200))
        return _texts(res)
    except Exception as e:  # noqa: BLE001
        log.warning("mem0 get_all: %s", e)
        return []


async def forget(user_id: str) -> bool:
    try:
        await asyncio.to_thread(lambda: _memory().delete_all(user_id=user_id))
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("mem0 delete_all: %s", e)
        return False

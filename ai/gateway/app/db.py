"""Acceso a la memoria base (Supabase + pgvector)."""
from __future__ import annotations

from typing import Any

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from . import config

pool: AsyncConnectionPool | None = None


async def open_pool() -> None:
    global pool
    if config.DATABASE_URL and pool is None:
        # prepare_threshold=None: compatible con el «pooler» de Supabase
        pool = AsyncConnectionPool(
            config.DATABASE_URL,
            min_size=1,
            max_size=10,
            open=False,
            kwargs={"autocommit": True, "prepare_threshold": None, "row_factory": dict_row},
        )
        await pool.open(wait=True, timeout=30)


async def close_pool() -> None:
    if pool is not None:
        await pool.close()


async def fetch(sql: str, *args: Any) -> list[dict]:
    assert pool is not None, "Sin DATABASE_URL"
    async with pool.connection() as conn:
        cur = await conn.execute(sql, args)
        return await cur.fetchall() if cur.description else []


async def execute(sql: str, *args: Any) -> None:
    assert pool is not None, "Sin DATABASE_URL"
    async with pool.connection() as conn:
        await conn.execute(sql, args)


def vec(v: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in v) + "]"


async def setting(key: str, default: Any) -> Any:
    rows = await fetch("select value from public.ai_settings where key = %s", key)
    if not rows:
        return default
    # psycopg ya convierte jsonb en valores de Python (texto, lista, número…)
    return rows[0]["value"]


async def match_knowledge(embedding: list[float], k: int = 6) -> list[dict]:
    return await fetch(
        "select knowledge_id, title, content, source, origin_url, similarity "
        "from public.match_ai_knowledge(%s::extensions.vector, %s)",
        vec(embedding),
        k,
    )

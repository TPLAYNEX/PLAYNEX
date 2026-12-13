"""Memoria base: vectores, copia de la metodología de Vision, PDF e investigación periódica."""
from __future__ import annotations

import hashlib
import io
import json
import logging
import re
import time

import httpx
from pypdf import PdfReader

from . import config, db, llm, web

log = logging.getLogger("playnex.knowledge")


def chunks(text: str, size: int = 900, overlap: int = 150) -> list[str]:
    """Trocea por párrafos, sin pasar de `size` caracteres y con un poco de solape."""
    text = re.sub(r"[ \t]+", " ", text).strip()
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    out, cur = [], ""
    for p in paras:
        while len(p) > size:
            head, p = p[:size], p[size - overlap :]
            if cur:
                out.append(cur)
                cur = ""
            out.append(head)
        if len(cur) + len(p) + 2 <= size:
            cur = f"{cur}\n\n{p}" if cur else p
        else:
            if cur:
                out.append(cur)
            cur = (cur[-overlap:] + "\n\n" + p) if cur else p
    if cur:
        out.append(cur)
    return out or [text[:size]]


async def embed_pending(limit: int = 20) -> int:
    """Calcula los vectores de los conocimientos aprobados que lo necesitan y limpia los demás."""
    await db.execute(
        "delete from public.ai_knowledge_chunks c using public.ai_knowledge k "
        "where k.id = c.knowledge_id and k.status <> 'approved'"
    )
    rows = await db.fetch(
        "select id, title, body from public.ai_knowledge "
        "where status = 'approved' and (embedded_at is null or embedded_at < updated_at) order by updated_at limit %s",
        limit,
    )
    for r in rows:
        parts = chunks(r["body"])
        vectors = await llm.embed([f"{r['title']}\n{p}" for p in parts])
        await db.execute("delete from public.ai_knowledge_chunks where knowledge_id = %s", r["id"])
        for i, (p, v) in enumerate(zip(parts, vectors)):
            await db.execute(
                "insert into public.ai_knowledge_chunks (knowledge_id, chunk_index, content, embedding) values (%s, %s, %s, %s::extensions.vector)",
                r["id"], i, p, db.vec(v),
            )
        await db.execute("update public.ai_knowledge set embedded_at = now() where id = %s", r["id"])
    return len(rows)


async def sync_playnex() -> int:
    """Copia la metodología de Vision (memoria base y golpes) como conocimiento «playnex»."""
    items: list[tuple[str, str, str, str]] = []
    for a in await db.fetch("select slug, title, body, category from public.vision_knowledge where status = 'validated'"):
        topic = "technique" if a["category"] in ("technique", "improve") else "methodology"
        items.append((f"vision_knowledge:{a['slug']}", a["title"], a["body"], topic))
    for g in await db.fetch("select stroke, name, objective, steps from public.vision_stroke_guides where active"):
        steps = g["steps"] if isinstance(g["steps"], list) else json.loads(g["steps"] or "[]")
        body = (f"Objetivo táctico: {g['objective']}\n\n" if g["objective"] else "") + "\n".join(
            f"{i + 1}. {s.get('title', '')}: {s.get('detail', '')}" for i, s in enumerate(steps)
        )
        items.append((f"vision_stroke:{g['stroke']}", f"Golpe: {g['name']}", body or g["name"], "technique"))
    changed = 0
    keys = []
    for key, title, body, topic in items:
        keys.append(key)
        rows = await db.fetch("select id, title, body from public.ai_knowledge where origin_key = %s", key)
        if not rows:
            await db.execute(
                "insert into public.ai_knowledge (title, body, topic, source, status, origin_key, created_by) "
                "values (%s, %s, %s, 'playnex', 'approved', %s, null)",
                title[:300], body[:60000], topic, key,
            )
            changed += 1
        elif rows[0]["title"] != title[:300] or rows[0]["body"] != body[:60000]:
            await db.execute("update public.ai_knowledge set title = %s, body = %s where id = %s", title[:300], body[:60000], rows[0]["id"])
            changed += 1
    if keys:
        await db.execute("delete from public.ai_knowledge where source = 'playnex' and not (origin_key = any(%s))", keys)
    return changed


async def process_documents() -> int:
    """Convierte en conocimientos los PDF subidos desde el panel (son del propietario: aprobados)."""
    if not (config.SUPABASE_URL and config.SUPABASE_SERVICE_KEY):
        return 0
    docs = await db.fetch("select id, title, storage_path, created_by from public.ai_documents where status = 'uploaded' order by created_at limit 3")
    for d in docs:
        await db.execute("update public.ai_documents set status = 'processing' where id = %s", d["id"])
        try:
            async with httpx.AsyncClient(timeout=120) as c:
                r = await c.get(
                    f"{config.SUPABASE_URL}/storage/v1/object/ai-documents/{d['storage_path']}",
                    headers={"Authorization": f"Bearer {config.SUPABASE_SERVICE_KEY}", "apikey": config.SUPABASE_SERVICE_KEY},
                )
                r.raise_for_status()
            reader = PdfReader(io.BytesIO(r.content))
            pages = [(p.extract_text() or "").strip() for p in reader.pages]
            # Un conocimiento por cada bloque de ~6 páginas, para que el panel sea manejable
            for start in range(0, len(pages), 6):
                text = "\n\n".join(x for x in pages[start : start + 6] if x)
                if len(text) < 40:
                    continue
                last = min(start + 6, len(pages))
                await db.execute(
                    "insert into public.ai_knowledge (title, body, topic, source, status, document_id, origin_key, created_by) "
                    "values (%s, %s, 'other', 'own', 'approved', %s, %s, %s) on conflict (origin_key) do nothing",
                    f"{d['title']} (págs. {start + 1}–{last})"[:300], text[:60000], d["id"], f"pdf:{d['id']}:{start}", d["created_by"],
                )
            await db.execute(
                "update public.ai_documents set status = 'processed', pages = %s, processed_at = now(), error = null where id = %s",
                len(pages), d["id"],
            )
        except Exception as e:  # noqa: BLE001
            log.warning("PDF %s: %s", d["id"], e)
            await db.execute("update public.ai_documents set status = 'error', error = %s where id = %s", str(e)[:500], d["id"])
    return len(docs)


RESEARCH_PROMPT = (
    "Eres investigador de pádel y ciencias del deporte. Resume en español, en 5-10 frases claras, lo que aporta "
    "esta fuente que sea útil para entrenadores y jugadores (técnica, táctica, biomecánica, prevención o metodología). "
    "No inventes nada que no diga el texto. Si no aporta nada útil, responde solo: NADA."
)


async def research(topics: list[str] | None = None, per_topic: int = 2) -> int:
    """Busca estudios y fuentes nuevas y las deja como PROPUESTAS pendientes de aprobar."""
    if topics is None:
        topics = await db.setting("research_topics", [])
    added = 0
    for topic in topics[:10]:
        results = await web.search(f"{topic} estudio", science=True) or await web.search(f"{topic} estudio científico")
        for res in results:
            if added >= per_topic * len(topics):
                break
            if await db.fetch("select 1 from public.ai_knowledge where origin_url = %s", res["url"]):
                continue
            text = await web.read(res["url"], max_chars=6000) or res.get("snippet", "")
            if len(text) < 200:
                continue
            summary = await llm.complete(
                [{"role": "system", "content": RESEARCH_PROMPT}, {"role": "user", "content": f"Fuente: {res['title']}\n{res['url']}\n\n{text}"}]
            )
            if not summary or summary.strip().upper().startswith("NADA"):
                continue
            await db.execute(
                "insert into public.ai_knowledge (title, body, topic, source, status, origin_url, created_by) "
                "values (%s, %s, 'other', 'external', 'pending', %s, null)",
                f"Propuesta: {res['title']}"[:300], f"{summary}\n\nFuente: {res['url']}", res["url"],
            )
            added += 1
            break  # una propuesta nueva por tema y ronda
    return added


_last_research = time.time()  # la primera ronda, pasado el intervalo (o con «Investigar ahora»)


async def background_tick() -> None:
    """Se ejecuta cada minuto: copia la metodología, procesa PDF, calcula vectores e investiga."""
    global _last_research
    try:
        await sync_playnex()
        await process_documents()
        while await embed_pending() > 0:
            pass
        if config.RESEARCH_ENABLED:
            every_h = float(await db.setting("research_every_hours", 168) or 168)
            if every_h > 0 and time.time() - _last_research > every_h * 3600:
                _last_research = time.time()
                n = await research()
                log.info("Investigación periódica: %s propuestas nuevas", n)
    except Exception as e:  # noqa: BLE001
        log.warning("Tarea de fondo: %s", e)


def content_hash(text: str) -> str:
    return hashlib.sha1(text.encode()).hexdigest()

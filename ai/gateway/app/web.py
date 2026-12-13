"""Internet en tiempo real: SearXNG (buscar) + Crawl4AI (leer las páginas)."""
from __future__ import annotations

import asyncio
import re

import httpx

from . import config

client = httpx.AsyncClient(timeout=httpx.Timeout(25, connect=8), follow_redirects=True)

# Fuentes científicas que SearXNG trae de serie
SCIENCE_ENGINES = "arxiv,pubmed,semantic scholar,crossref,openairepublications"


async def search(query: str, science: bool = False, limit: int = 6) -> list[dict]:
    params = {"q": query, "format": "json", "safesearch": 1}
    if science:
        params["engines"] = SCIENCE_ENGINES
    try:
        r = await client.get(f"{config.SEARXNG_URL}/search", params=params)
        r.raise_for_status()
        results = r.json().get("results", [])
    except Exception:  # noqa: BLE001
        return []
    seen, out = set(), []
    for x in results:
        url = x.get("url") or ""
        if not url.startswith("http") or url in seen:
            continue
        seen.add(url)
        out.append({"title": (x.get("title") or url)[:200], "url": url, "snippet": (x.get("content") or "")[:400], "engine": x.get("engine", "")})
        if len(out) >= limit:
            break
    return out


def _markdown_of(data: dict) -> str:
    """Saca el texto en markdown de las distintas formas de respuesta de Crawl4AI."""
    if isinstance(data.get("markdown"), str):
        return data["markdown"]
    results = data.get("results") or ([data["result"]] if data.get("result") else [])
    for res in results:
        md = res.get("markdown")
        if isinstance(md, str) and md:
            return md
        if isinstance(md, dict):
            return md.get("fit_markdown") or md.get("raw_markdown") or ""
    return ""


async def read(url: str, max_chars: int = 3500) -> str:
    headers = {"Authorization": f"Bearer {config.CRAWL4AI_TOKEN}"} if config.CRAWL4AI_TOKEN else {}
    text = ""
    try:
        r = await client.post(f"{config.CRAWL4AI_URL}/md", json={"url": url, "f": "fit"}, headers=headers, timeout=45)
        if r.status_code == 200:
            text = _markdown_of(r.json())
        if not text:
            r = await client.post(
                f"{config.CRAWL4AI_URL}/crawl",
                json={"urls": [url], "crawler_config": {"type": "CrawlerRunConfig", "params": {"cache_mode": "bypass", "stream": False}}},
                headers=headers,
                timeout=60,
            )
            if r.status_code == 200:
                text = _markdown_of(r.json())
    except Exception:  # noqa: BLE001
        return ""
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:max_chars]


async def search_and_read(query: str, science: bool = False, read_top: int = 2) -> list[dict]:
    results = await search(query, science=science)
    texts = await asyncio.gather(*(read(r["url"]) for r in results[:read_top]))
    for r, t in zip(results, texts):
        r["text"] = t
    return results


async def health() -> dict:
    out: dict = {}
    try:
        r = await client.get(f"{config.SEARXNG_URL}/search", params={"q": "padel", "format": "json"}, timeout=15)
        out["searxng"] = {"ok": r.status_code == 200, "results": len(r.json().get("results", [])) if r.status_code == 200 else 0}
    except Exception as e:  # noqa: BLE001
        out["searxng"] = {"ok": False, "error": str(e)[:200]}
    try:
        r = await client.get(f"{config.CRAWL4AI_URL}/health", timeout=8)
        out["crawl4ai"] = {"ok": r.status_code == 200}
    except Exception as e:  # noqa: BLE001
        out["crawl4ai"] = {"ok": False, "error": str(e)[:200]}
    return out

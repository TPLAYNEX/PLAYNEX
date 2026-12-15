"""Servidor de IA de PuntoLab: une Qwen (Ollama), la memoria base (pgvector), internet (SearXNG +
Crawl4AI) y la memoria de cada usuario (Mem0). La web le habla con un token secreto."""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
import secrets
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import config, db, knowledge, llm, memory, web

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("playnex")


async def _loop() -> None:
    while True:
        await knowledge.background_tick()
        await asyncio.sleep(config.SYNC_EVERY_S)


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    await db.open_pool()
    task = asyncio.create_task(_loop()) if db.pool else None
    yield
    if task:
        task.cancel()
    await db.close_pool()


app = FastAPI(title="PuntoLab IA", lifespan=lifespan)


def auth(authorization: str = Header(default="")) -> None:
    token = authorization.removeprefix("Bearer ").strip()
    if not config.GATEWAY_TOKEN or not secrets.compare_digest(token, config.GATEWAY_TOKEN):
        raise HTTPException(401, "token")


# Salud -------------------------------------------------------------------------------------------
@app.get("/health")
async def health(detail: bool = False, authorization: str = Header(default="")) -> dict:
    if not detail:
        return {"ok": True}
    auth(authorization)
    out = {"ollama": await llm.health(), **(await web.health())}
    try:
        rows = await db.fetch(
            "select count(*) filter (where status = 'approved') as approved, count(*) filter (where status = 'pending') as pending, "
            "count(*) filter (where status = 'approved' and embedded_at is not null) as embedded from public.ai_knowledge"
        )
        out["knowledge"] = {"ok": True, **{k: int(v) for k, v in rows[0].items()}}
    except Exception as e:  # noqa: BLE001
        out["knowledge"] = {"ok": False, "error": str(e)[:200]}
    out["memory"] = {"ok": True, "store": "mem0 + pgvector (propio)"}
    return out


# Chat --------------------------------------------------------------------------------------------
class Turn(BaseModel):
    role: str
    content: str


class ChatIn(BaseModel):
    user_id: str = Field(min_length=8, max_length=64)
    message: str = Field(min_length=1, max_length=4000)
    history: list[Turn] = []
    player_context: str = ""
    web: str = "auto"  # auto | on | off
    locale: str = "es"


WEB_HINTS = re.compile(
    r"\b(estudio|estudios|investigaci|cient[ií]fic|evidencia|paper|art[ií]culo|fuente|actual|hoy|[uú]ltim|noticia|"
    r"20[2-3][0-9]|ranking|resultado|precio|qui[eé]n es|study|research|evidence|news|latest)",
    re.I,
)
SCIENCE_HINTS = re.compile(r"\b(estudio|investigaci|cient[ií]fic|evidencia|paper|study|research|evidence)", re.I)


def sse(event: str, data) -> bytes:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode()


SYSTEM = """Eres la inteligencia artificial de PuntoLab, una plataforma internacional de pádel.
Puedes conversar sobre cualquier tema. Responde en el idioma del usuario, claro y práctico, y ve al grano.

Reglas sobre el conocimiento (muy importantes):
1. [MEMORIA PuntoLab] son los conocimientos propios de la web (técnica, táctica, biomecánica y metodología). Tienen
   prioridad: si tratan el tema, básate en ellos y dilo («Según la metodología de PuntoLab…»).
2. [INTERNET] es información externa actual. Úsala para complementar, contrástala y cita SIEMPRE la fuente con su
   enlace en formato [título](url). Si contradice la memoria PuntoLab, explica la diferencia sin cambiar la memoria.
3. [MEMORIA DEL USUARIO] y [DATOS DEL JUGADOR] son de esta persona: úsalos para personalizar, sin inventar nada.
4. Distingue siempre de dónde sale cada cosa. Si no sabes algo, dilo. No inventes estudios ni enlaces.
5. No hagas diagnósticos médicos: ante dolor o lesión, recomienda ver a un profesional.

Instrucciones del propietario:
{instructions}"""


@app.post("/v1/chat", dependencies=[Depends(auth)])
async def chat(body: ChatIn) -> StreamingResponse:
    async def gen():
        sources: list[dict] = []
        try:
            instructions = await db.setting("instructions", "") if db.pool else ""
            # 1) Memoria base (prioritaria)
            kb: list[dict] = []
            if db.pool:
                try:
                    [q] = await llm.embed([body.message])
                    kb = [r for r in await db.match_knowledge(q, 6) if r["similarity"] >= 0.35]
                except Exception as e:  # noqa: BLE001
                    log.warning("memoria base: %s", e)
            # 2) Memoria del usuario (Mem0)
            mine = await memory.search(body.user_id, body.message, 6)
            # 3) Internet si hace falta
            use_web = body.web == "on" or (
                body.web == "auto" and (WEB_HINTS.search(body.message) is not None or not kb or kb[0]["similarity"] < 0.5)
            )
            net: list[dict] = []
            if use_web:
                yield sse("status", {"step": "web"})
                net = await web.search_and_read(body.message, science=bool(SCIENCE_HINTS.search(body.message)))

            ctx = []
            for i, r in enumerate(kb, 1):
                tag = f"M{i}"
                ctx.append(f"[MEMORIA PuntoLab {tag}] {r['title']}\n{r['content']}")
                sources.append({"kind": "playnex" if r["source"] == "playnex" else "own" if r["source"] == "own" else "approved_external", "ref": tag, "title": r["title"], "url": r["origin_url"]})
            for i, r in enumerate(net, 1):
                tag = f"W{i}"
                ctx.append(f"[INTERNET {tag}] {r['title']} — {r['url']}\n{r.get('text') or r.get('snippet', '')}")
                sources.append({"kind": "web", "ref": tag, "title": r["title"], "url": r["url"]})
            if mine:
                ctx.append("[MEMORIA DEL USUARIO]\n" + "\n".join(f"- {m}" for m in mine))
                sources.append({"kind": "user_memory", "ref": "U", "title": f"{len(mine)} recuerdos tuyos", "url": None})
            if body.player_context:
                ctx.append(f"[DATOS DEL JUGADOR EN PuntoLab]\n{body.player_context[:4000]}")
            yield sse("sources", sources)

            today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
            messages = [{"role": "system", "content": SYSTEM.format(instructions=instructions or "(ninguna)") + f"\nFecha de hoy: {today}."}]
            messages += [{"role": t.role if t.role in ("user", "assistant") else "user", "content": t.content[:4000]} for t in body.history[-10:]]
            user_msg = body.message if not ctx else "Contexto:\n\n" + "\n\n".join(ctx) + f"\n\nPregunta: {body.message}"
            messages.append({"role": "user", "content": user_msg})

            answer = []
            async for piece in llm.chat_stream(messages):
                answer.append(piece)
                yield sse("token", piece)
            text = "".join(answer).strip()
            yield sse("done", {"ok": True})
            # 4) Guardar lo importante en la memoria del usuario (en segundo plano)
            asyncio.create_task(memory.add(body.user_id, [{"role": "user", "content": body.message}, {"role": "assistant", "content": text[:4000]}]))
        except Exception as e:  # noqa: BLE001
            log.exception("chat")
            yield sse("error", {"message": str(e)[:300]})

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# Memoria del usuario ------------------------------------------------------------------------------
class MemIn(BaseModel):
    user_id: str
    text: str
    infer: bool = True


@app.post("/v1/memory/add", dependencies=[Depends(auth)])
async def memory_add(body: MemIn) -> dict:
    return {"ok": await memory.add(body.user_id, [{"role": "user", "content": body.text}], infer=body.infer)}


@app.post("/v1/memory/search", dependencies=[Depends(auth)])
async def memory_search(body: MemIn) -> dict:
    return {"results": await memory.search(body.user_id, body.text)}


@app.get("/v1/memory/{user_id}", dependencies=[Depends(auth)])
async def memory_list(user_id: str) -> dict:
    return {"results": await memory.all_for(user_id)}


@app.delete("/v1/memory/{user_id}", dependencies=[Depends(auth)])
async def memory_forget(user_id: str) -> dict:
    return {"ok": await memory.forget(user_id)}


# Memoria base ------------------------------------------------------------------------------------
@app.post("/v1/sync", dependencies=[Depends(auth)])
async def sync_now() -> dict:
    copied = await knowledge.sync_playnex()
    docs = await knowledge.process_documents()
    embedded = 0
    while (n := await knowledge.embed_pending()) > 0:
        embedded += n
    return {"playnex": copied, "documents": docs, "embedded": embedded}


class ResearchIn(BaseModel):
    topics: list[str] | None = None


@app.post("/v1/research/run", dependencies=[Depends(auth)])
async def research_now(body: ResearchIn) -> dict:
    return {"proposals": await knowledge.research(body.topics)}


class WebIn(BaseModel):
    query: str = ""
    url: str = ""


@app.post("/v1/web/search", dependencies=[Depends(auth)])
async def web_search(body: WebIn) -> dict:
    return {"results": await web.search(body.query)}


@app.post("/v1/web/read", dependencies=[Depends(auth)])
async def web_read(body: WebIn) -> dict:
    return {"text": await web.read(body.url)}

"""Prueba real del servidor de IA de PuntoLab (se ejecuta en GitHub Actions con un Qwen pequeño).
Comprueba cada componente: Ollama/Qwen, memoria base (pgvector), SearXNG, Crawl4AI y Mem0."""
import json
import os
import subprocess
import sys
import time
import urllib.request

BASE = os.environ.get("GATEWAY", "http://127.0.0.1:8000")
TOKEN = os.environ["AI_GATEWAY_TOKEN"]
PG = os.environ.get("PG", "postgresql://postgres:postgres@127.0.0.1:54322/postgres")
fails: list[str] = []


def call(path, body=None, method=None, timeout=600):
    req = urllib.request.Request(BASE + path, method=method or ("POST" if body is not None else "GET"))
    req.add_header("Authorization", f"Bearer {TOKEN}")
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, data, timeout=timeout) as r:
        return r.read().decode()


def check(name, ok, info=""):
    print(("OK   " if ok else "FALLO") + f" · {name} {info}", flush=True)
    if not ok:
        fails.append(name)


def chat(message, web="off"):
    raw = call("/v1/chat", {"user_id": "00000000-0000-0000-0000-0000000000aa", "message": message, "web": web})
    tokens, sources, err = [], [], None
    for block in raw.split("\n\n"):
        lines = dict(l.split(": ", 1) for l in block.split("\n") if ": " in l)
        ev, data = lines.get("event"), lines.get("data")
        if not ev or data is None:
            continue
        val = json.loads(data)
        if ev == "token":
            tokens.append(val)
        elif ev == "sources":
            sources = val
        elif ev == "error":
            err = val
    return "".join(tokens), sources, err


# 1) Salud de todos los servicios
health = json.loads(call("/health?detail=1"))
print(json.dumps(health, ensure_ascii=False, indent=1))
check("Ollama responde", health["ollama"].get("ok"))
check("Modelo Qwen descargado", health["ollama"].get("chat_ready"), health["ollama"].get("models"))
check("SearXNG responde", health["searxng"].get("ok"), health["searxng"])
check("Crawl4AI responde", health["crawl4ai"].get("ok"))
check("Memoria base accesible", health["knowledge"].get("ok"), health["knowledge"])

# 2) Memoria base: un conocimiento propio de prueba y la copia de la metodología de Vision
subprocess.run(
    ["psql", PG, "-v", "ON_ERROR_STOP=1", "-c",
     "insert into public.ai_knowledge (title, body, topic) values ('Dato de prueba ZQX', "
     "'En PuntoLab el ejercicio ZQX consiste en 30 bandejas seguidas apuntando a la reja con el codo alto.', 'technique')"],
    check=True,
)
t = time.time()
sync = json.loads(call("/v1/sync", {}))
print("sync", sync, f"{time.time() - t:.0f}s")
check("Vectores calculados (pgvector)", sync["embedded"] >= 1, sync)
check("Metodología de Vision copiada", sync["playnex"] >= 1 or sync["embedded"] >= 30, sync)

# 3) Chat con la memoria base, sin internet
t = time.time()
text, sources, err = chat("¿En qué consiste el ejercicio ZQX de PuntoLab?", web="off")
print("respuesta:", text[:500], f"({time.time() - t:.0f}s)")
check("Respuesta progresiva de Qwen", len(text) > 20 and not err, err or "")
check("Usa la memoria base como fuente", any("ZQX" in (s.get("title") or "") for s in sources), [s.get("title") for s in sources])

# 4) Internet: buscar y leer
res = json.loads(call("/v1/web/search", {"query": "padel sport"}))["results"]
print("búsqueda:", [r["url"] for r in res[:5]])
check("SearXNG devuelve resultados", len(res) > 0)
page = json.loads(call("/v1/web/read", {"url": "https://example.com"}))["text"]
check("Crawl4AI lee una página", "domain" in page.lower() and len(page) > 40, page[:120])

# 5) Memoria del usuario (Mem0), separada por usuario
call("/v1/memory/add", {"user_id": "usuario-prueba-1", "text": "Soy zurdo y juego en el lado del revés.", "infer": False})
found = json.loads(call("/v1/memory/search", {"user_id": "usuario-prueba-1", "text": "¿Con qué mano juego?"}))["results"]
other = json.loads(call("/v1/memory/search", {"user_id": "usuario-prueba-2", "text": "¿Con qué mano juego?"}))["results"]
check("Mem0 recuerda al usuario", any("zurdo" in m for m in found), found)
check("Mem0 no mezcla usuarios", not other, other)

# 6) Chat con internet (informativo: depende de los buscadores públicos)
text, sources, err = chat("Busca un estudio sobre lesiones en pádel y cita la fuente", web="on")
print("con internet:", text[:400], [s.get("url") for s in sources if s.get("kind") == "web"], err)

# 7) Investigación periódica (informativo)
try:
    print("investigación:", call("/v1/research/run", {"topics": ["biomecánica del pádel"]}))
except Exception as e:  # noqa: BLE001
    print("investigación: error", e)

print("\nFALLOS:", fails if fails else "ninguno")
sys.exit(1 if fails else 0)

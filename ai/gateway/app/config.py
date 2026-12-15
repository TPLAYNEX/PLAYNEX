"""Configuración del servidor de IA de PuntoLab (todo por variables de entorno)."""
import os


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


GATEWAY_TOKEN = env("AI_GATEWAY_TOKEN")  # lo comparte con la web; sin él no responde
DATABASE_URL = env("DATABASE_URL")  # Postgres de Supabase (memoria base)
SUPABASE_URL = env("SUPABASE_URL")  # para descargar los PDF del almacén
SUPABASE_SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY")

OLLAMA_URL = env("OLLAMA_URL", "http://ollama:11434")
CHAT_MODEL = env("CHAT_MODEL", "qwen3:4b")
EMBED_MODEL = env("EMBED_MODEL", "qwen3-embedding:0.6b")
EMBED_DIMS = int(env("EMBED_DIMS", "1024"))
NUM_CTX = int(env("NUM_CTX", "8192"))

SEARXNG_URL = env("SEARXNG_URL", "http://searxng:8080")
CRAWL4AI_URL = env("CRAWL4AI_URL", "http://crawl4ai:11235")
CRAWL4AI_TOKEN = env("CRAWL4AI_API_TOKEN")

MEMORY_DB_URL = env("MEMORY_DB_URL", "postgresql://mem0:mem0@memdb:5432/mem0")
MEMORY_HISTORY = env("MEMORY_HISTORY_PATH", "/data/mem0-history.db")

# Tareas de fondo
SYNC_EVERY_S = int(env("SYNC_EVERY_S", "60"))
RESEARCH_ENABLED = env("RESEARCH_ENABLED", "1") == "1"

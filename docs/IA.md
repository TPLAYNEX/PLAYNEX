# IA propia de PuntoLab

Toda de código abierto, sin APIs de pago ni límites comerciales de mensajes. El límite real es la
potencia del servidor donde se ejecute.

## Piezas

| Pieza | Qué hace | Dónde vive |
|---|---|---|
| **Ollama + Qwen3** (`qwen3:4b` por defecto) | Redacta las respuestas, en directo | Servidor de IA (Docker) |
| **Qwen3-Embedding 0.6B** | Convierte textos en vectores (1024) para buscar por significado | Servidor de IA |
| **Supabase + pgvector** | Memoria base: `ai_knowledge` (conocimientos), `ai_knowledge_chunks` (vectores), `ai_documents` (PDF), `ai_settings` (instrucciones), `ai_conversations`/`ai_messages` (chats de cada usuario) | Supabase (migración `20261214000035`) |
| **SearXNG** | Buscador de internet propio (incluye arXiv, PubMed, Semantic Scholar, Crossref) | Servidor de IA |
| **Crawl4AI** | Lee las páginas encontradas y las pasa a texto | Servidor de IA |
| **Mem0** | Memoria personal de cada usuario (características, errores, objetivos, evolución), separada por usuario en su propia base de datos | Servidor de IA (`memdb`) |
| **Pasarela** (`ai/gateway`, FastAPI) | Une todo, responde en directo (SSE), sincroniza la memoria, procesa PDF e investiga | Servidor de IA |

La web (Cloudflare/Netlify) solo habla con la pasarela, con un token secreto (`AI_GATEWAY_URL` y
`AI_GATEWAY_TOKEN`). Sin ellos la IA está «apagada» y el chat responde con la memoria de la
metodología, como antes.

## Cómo responde

1. **Memoria PuntoLab primero**: busca por significado en los conocimientos aprobados (los del
   propietario, los PDF y la copia automática de la metodología de Vision).
2. **Memoria del usuario** (Mem0) y **datos del jugador** (perfil y últimos análisis de Vision).
3. **Internet** si hace falta (o si el usuario lo pide): SearXNG + Crawl4AI, citando los enlaces.
4. Qwen redacta la respuesta y la web la muestra según se escribe, con las fuentes separadas por tipo.
5. Al terminar, Mem0 guarda lo importante de la conversación para ese usuario.

## Reglas de la memoria

- Las propuestas que la IA encuentra en internet (investigación periódica, `research_topics`) entran
  como **pendientes**: no se usan hasta que el propietario las aprueba en Administración → IA propia.
- La IA nunca modifica ni borra conocimientos aprobados. La copia de la metodología de Vision solo
  cambia cuando cambia Vision.
- Cada usuario solo ve sus conversaciones (RLS) y su memoria de Mem0 va por su `user_id`.

## Puesta en marcha

- **Prueba automática**: `.github/workflows/ia.yml` levanta todo con un Qwen pequeño y comprueba cada
  pieza en cada cambio de `ai/`.
- **Servidor**: `.github/workflows/ia-servidor.yml` instala o actualiza por SSH (Docker, modelos, HTTPS
  con Caddy). Después, guardar `AI_GATEWAY_URL` y `AI_GATEWAY_TOKEN` en GitHub Secrets: la siguiente
  publicación conecta la web (Cloudflare). En Netlify, las mismas dos variables en su panel.

## Modelo según el servidor

| Servidor | Modelo recomendado |
|---|---|
| 2 núcleos ARM / 12 GB (Oracle Always Free) | `qwen3:1.7b` (rápido) o `qwen3:4b` (mejor, más lento) |
| 4–8 núcleos / 16 GB, sin GPU | `qwen3:4b` |
| GPU NVIDIA de 8–12 GB | `qwen3:8b` |
| GPU de 16–24 GB | `qwen3:14b` |

## Crecer

- Más usuarios a la vez: subir `OLLAMA_NUM_PARALLEL` y la RAM, o añadir GPU.
- Muchos más: varias máquinas con Ollama detrás de un balanceador; la pasarela no guarda estado
  (todo está en Supabase y `memdb`), así que se puede replicar.

## Servidor gratuito en Oracle Cloud (automático)

Oracle a menudo responde «Out of capacity» al crear el servidor gratuito Ampere. El proceso
**«Crear el servidor gratuito en Oracle»** (`.github/workflows/oracle-servidor.yml`) lo reintenta solo:

1. Necesita dos secretos en GitHub: `OCI_CONFIG` (texto del «Configuration file preview» de la API key)
   y `OCI_KEY` (contenido del archivo de clave privada). La misma clave sirve para entrar por SSH.
2. Crea la red `playnex-red` con subred pública y abre los puertos 22, 80 y 443.
3. Prueba 2 OCPU / 12 GB y, si no hay hueco, 1 OCPU / 6 GB, cada 4 minutos durante ~5,5 h,
   y se repite automáticamente cada 6 horas hasta conseguirlo.
4. Al conseguirlo abre un aviso en GitHub (llega por correo) con la IP y, si existe `AI_GATEWAY_TOKEN`,
   lanza la instalación de la IA, que a su vez vuelve a publicar la web con la dirección de la IA.

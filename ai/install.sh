#!/usr/bin/env bash
# Instala o actualiza el servidor de IA de PuntoLab en Ubuntu/Debian (se ejecuta en el servidor).
set -euo pipefail
cd ~/playnex-ai

# 1) Docker (script oficial) si no está
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER" || true
fi
DOCKER="docker"; docker ps >/dev/null 2>&1 || DOCKER="sudo docker"

# 1b) Algunos proveedores (p. ej. Oracle Cloud) traen el cortafuegos de Ubuntu cerrado: se abren 80 y 443 (HTTPS)
if sudo iptables -L INPUT -n 2>/dev/null | grep -q "REJECT"; then
  for port in 80 443; do
    sudo iptables -C INPUT -p tcp --dport $port -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 -p tcp --dport $port -j ACCEPT
  done
  command -v netfilter-persistent >/dev/null && sudo netfilter-persistent save || true
fi

# 2) Configuración: se conservan las contraseñas internas que ya existan
if [ -f .env.new ]; then
  if [ -f .env ]; then
    keep_mem=$(grep '^MEMORY_DB_PASSWORD=' .env | cut -d= -f2- || true)
    keep_sx=$(grep '^SEARXNG_SECRET=' .env | cut -d= -f2- || true)
    keep_cr=$(grep '^CRAWL4AI_API_TOKEN=' .env | cut -d= -f2- || true)
  fi
  grep -v '^MEMORY_DB_PASSWORD_KEEP=' .env.new > .env
  sed -i "s/^SEARXNG_SECRET=.*/SEARXNG_SECRET=${keep_sx:-$(openssl rand -hex 32)}/" .env
  sed -i "s/^CRAWL4AI_API_TOKEN=.*/CRAWL4AI_API_TOKEN=${keep_cr:-$(openssl rand -hex 24)}/" .env
  echo "MEMORY_DB_PASSWORD=${keep_mem:-$(openssl rand -hex 16)}" >> .env
  rm .env.new
  chmod 600 .env
fi

# 3) GPU NVIDIA si la hay
if command -v nvidia-smi >/dev/null && [ ! -f docker-compose.gpu.yml ]; then
  cat > docker-compose.gpu.yml <<'YML'
services:
  ollama:
    deploy:
      resources:
        reservations:
          devices: [{ driver: nvidia, count: all, capabilities: [gpu] }]
YML
fi
FILES="-f docker-compose.yml"; [ -f docker-compose.gpu.yml ] && FILES="$FILES -f docker-compose.gpu.yml"
PROFILE=""; grep -q '^AI_DOMAIN=.\+' .env && PROFILE="--profile public"

# 4) Arrancar (se reinicia solo si el servidor se reinicia)
$DOCKER compose $FILES $PROFILE up -d --build --remove-orphans
echo "Servidor de IA arrancado. Los modelos se descargan la primera vez (puede tardar unos minutos)."

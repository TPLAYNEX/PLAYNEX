#!/usr/bin/env bash
# Crea (si no existe) la red y el servidor gratuito «playnex-ia» en Oracle Cloud,
# reintentando mientras Oracle diga que no tiene capacidad. Requiere setup.sh antes.
#   MAX_MINUTES  minutos máximos reintentando en esta ejecución (por defecto 330)
#   WAIT_SECONDS espera entre intentos (por defecto 240; Oracle limita las peticiones seguidas)
set -euo pipefail
export OCI_CLI_SUPPRESS_FILE_PERMISSIONS_WARNING=True
MAX_MINUTES=${MAX_MINUTES:-330}
WAIT_SECONDS=${WAIT_SECONDS:-240}
ten=$(sed -n 's/^tenancy=//p' ~/.oci/config)
here=$(cd "$(dirname "$0")" && pwd)
out() { echo "$1=$2" >> "${GITHUB_OUTPUT:-/dev/null}"; }

ip=$(bash "$here/ip.sh")
if [ -n "$ip" ]; then
  echo "El servidor playnex-ia ya existe. IP: $ip"; out ip "$ip"; out created false; exit 0
fi

# --- Red: VCN «playnex-red» con salida a internet y subred pública ---------------------
vcn=$(oci network vcn list -c "$ten" --display-name playnex-red --query 'data[?"lifecycle-state"==`AVAILABLE`] | [0].id' --raw-output)
if [ -z "$vcn" ] || [ "$vcn" = "null" ]; then
  echo "Creando la red playnex-red…"
  vcn=$(oci network vcn create -c "$ten" --cidr-blocks '["10.0.0.0/16"]' --display-name playnex-red \
    --dns-label playnex --wait-for-state AVAILABLE --query 'data.id' --raw-output)
fi
vcnj=$(oci network vcn get --vcn-id "$vcn")
rt=$(echo "$vcnj" | jq -r '.data."default-route-table-id"')
sl=$(echo "$vcnj" | jq -r '.data."default-security-list-id"')

ig=$(oci network internet-gateway list -c "$ten" --vcn-id "$vcn" --query 'data[0].id' --raw-output)
if [ -z "$ig" ] || [ "$ig" = "null" ]; then
  ig=$(oci network internet-gateway create -c "$ten" --vcn-id "$vcn" --is-enabled true \
    --display-name playnex-internet --wait-for-state AVAILABLE --query 'data.id' --raw-output)
fi
oci network route-table update --rt-id "$rt" --force \
  --route-rules "[{\"destination\":\"0.0.0.0/0\",\"destinationType\":\"CIDR_BLOCK\",\"networkEntityId\":\"$ig\"}]" >/dev/null

# Cortafuegos de Oracle: SSH (22), web (80) y HTTPS (443) abiertos; se conservan las reglas que ya hubiera.
rules=$(oci network security-list get --security-list-id "$sl" | jq -c '
  .data."ingress-security-rules" as $r
  | [22,80,443] as $ports
  | ($r + [ $ports[] as $p
      | select([$r[] | select(.protocol=="6" and .source=="0.0.0.0/0" and (."tcp-options"."destination-port-range".min // -1)==$p)] | length == 0)
      | {protocol:"6", source:"0.0.0.0/0", isStateless:false, tcpOptions:{destinationPortRange:{min:$p,max:$p}}} ])
  | map(with_entries(.key |= (if .=="tcp-options" then "tcpOptions" elif .=="udp-options" then "udpOptions"
        elif .=="icmp-options" then "icmpOptions" elif .=="is-stateless" then "isStateless"
        elif .=="source-type" then "sourceType" else . end))
      | (if .tcpOptions then .tcpOptions |= with_entries(.key |= (if .=="destination-port-range" then "destinationPortRange" elif .=="source-port-range" then "sourcePortRange" else . end)) else . end)
      | del(.[] | nulls)) | walk(if type=="object" then with_entries(select(.value != null)) else . end)')
oci network security-list update --security-list-id "$sl" --force --ingress-security-rules "$rules" >/dev/null

subnet=$(oci network subnet list -c "$ten" --vcn-id "$vcn" --display-name playnex-publica --query 'data[0].id' --raw-output)
if [ -z "$subnet" ] || [ "$subnet" = "null" ]; then
  echo "Creando la subred pública…"
  subnet=$(oci network subnet create -c "$ten" --vcn-id "$vcn" --cidr-block 10.0.0.0/24 --display-name playnex-publica \
    --dns-label publica --route-table-id "$rt" --security-list-ids "[\"$sl\"]" --prohibit-public-ip-on-vnic false \
    --wait-for-state AVAILABLE --query 'data.id' --raw-output)
fi
echo "Red lista."

# --- Imagen Ubuntu 24.04 (no Minimal) para procesadores Ampere -----------------------
image=$(oci compute image list -c "$ten" --operating-system "Canonical Ubuntu" --operating-system-version "24.04" \
  --shape VM.Standard.A1.Flex --sort-by TIMECREATED --sort-order DESC --all \
  --query 'data[?!contains("display-name", `Minimal`)] | [0].id' --raw-output)
[ -n "$image" ] && [ "$image" != "null" ] || { echo "::error::No encuentro la imagen de Ubuntu 24.04"; exit 1; }
ads=$(oci iam availability-domain list -c "$ten" --query 'data[].name' --raw-output | jq -r '.[]')
meta=$(jq -nc --arg k "$(cat ~/.oci/ssh.pub)" '{ssh_authorized_keys:$k}')

# --- Reintentos hasta que haya hueco -------------------------------------------------
deadline=$(( $(date +%s) + MAX_MINUTES * 60 ))
n=0
while :; do
  for ad in $ads; do
    for cfg in '{"ocpus":2,"memoryInGBs":12}' '{"ocpus":1,"memoryInGBs":6}'; do
      n=$((n + 1))
      echo "Intento $n ($(date -u +%H:%M) UTC) · $ad · $cfg"
      if res=$(oci compute instance launch -c "$ten" --availability-domain "$ad" --shape VM.Standard.A1.Flex \
          --shape-config "$cfg" --image-id "$image" --subnet-id "$subnet" --assign-public-ip true \
          --display-name playnex-ia --boot-volume-size-in-gbs 100 --metadata "$meta" \
          --wait-for-state RUNNING --max-wait-seconds 900 2>&1); then
        echo "¡Servidor creado! ($cfg)"
        sleep 20
        ip=$(bash "$here/ip.sh")
        echo "IP pública: $ip"
        out ip "$ip"; out created true; out shape "$cfg"; exit 0
      fi
      msg=$(echo "$res" | tr '\n' ' ' | grep -oE '"message": "[^"]*"' | head -1 || true)
      echo "  → ${msg:-$(echo "$res" | tail -c 300)}"
      if ! echo "$res" | grep -qiE 'capacity|TooManyRequests|"status": (429|500|502|503)|InternalError|timed out|LimitExceeded'; then
        echo "::error::Oracle devolvió un error que no es de capacidad: ${msg:-ver arriba}"; exit 1
      fi
      if echo "$res" | grep -q 'LimitExceeded'; then
        # Puede quedar un servidor a medio crear de un intento anterior: si ya existe, se da por bueno.
        ip=$(bash "$here/ip.sh"); [ -n "$ip" ] && { out ip "$ip"; out created true; exit 0; }
      fi
      [ "$(date +%s)" -lt "$deadline" ] || { echo "Sin hueco todavía; la próxima ejecución automática lo volverá a intentar."; out created false; out retry true; exit 0; }
      sleep "$WAIT_SECONDS"
    done
  done
done

#!/usr/bin/env bash
# Escribe la IP pública del servidor «playnex-ia» (vacío si aún no existe). Requiere setup.sh antes.
set -euo pipefail
export OCI_CLI_SUPPRESS_FILE_PERMISSIONS_WARNING=True
ten=$(sed -n 's/^tenancy=//p' ~/.oci/config)
id=$(oci compute instance list -c "$ten" --display-name playnex-ia --all \
  --query 'data[?"lifecycle-state"!=`TERMINATED` && "lifecycle-state"!=`TERMINATING`] | [0].id' --raw-output 2>/dev/null || true)
[ -n "$id" ] && [ "$id" != "null" ] || exit 0
oci compute instance list-vnics --instance-id "$id" --query 'data[0]."public-ip"' --raw-output 2>/dev/null | grep -v '^null$' || true

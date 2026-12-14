#!/usr/bin/env bash
# Prepara la conexión con Oracle Cloud a partir de dos secretos de GitHub:
#   OCI_CONFIG  el texto que Oracle muestra al crear la «API key» (user, fingerprint, tenancy, region…)
#   OCI_KEY     el contenido del archivo de clave privada que Oracle descarga
# Deja ~/.oci/config y ~/.oci/key.pem listos, y la clave pública SSH en ~/.oci/ssh.pub
# (la misma clave sirve para entrar por SSH al servidor, así no hace falta otro secreto).
set -euo pipefail
: "${OCI_CONFIG:?Falta el secreto OCI_CONFIG}"
: "${OCI_KEY:?Falta el secreto OCI_KEY}"
mkdir -p ~/.oci && chmod 700 ~/.oci
# Oracle añade una línea «OCI_API_KEY» tras el final de la clave: se quita.
printf '%s\n' "$OCI_KEY" | tr -d '\r' | sed -n '/-----BEGIN/,/-----END/p' > ~/.oci/key.pem
chmod 600 ~/.oci/key.pem
{
  echo "[DEFAULT]"
  printf '%s\n' "$OCI_CONFIG" | tr -d '\r' | grep -E '^\s*(user|fingerprint|tenancy|region)\s*=' | sed -E 's/^\s+//; s/\s*=\s*/=/'
  echo "key_file=$HOME/.oci/key.pem"
} > ~/.oci/config
chmod 600 ~/.oci/config
for k in user fingerprint tenancy region; do
  grep -q "^$k=" ~/.oci/config || { echo "::error::En OCI_CONFIG falta la línea «$k=». Copia el texto completo del «Configuration file preview»."; exit 1; }
done
ssh-keygen -y -f ~/.oci/key.pem > ~/.oci/ssh.pub
echo "TENANCY=$(sed -n 's/^tenancy=//p' ~/.oci/config)" >> "${GITHUB_ENV:-/dev/null}"
pip install --quiet --disable-pip-version-check oci-cli >/dev/null
export OCI_CLI_SUPPRESS_FILE_PERMISSIONS_WARNING=True
oci iam region-subscription list --query 'data[0]."region-name"' --raw-output >/dev/null \
  || { echo "::error::Oracle no acepta la API key. Revisa que OCI_CONFIG y OCI_KEY sean de la misma clave."; exit 1; }
echo "Conexión con Oracle Cloud correcta."

#!/usr/bin/env bash
# =====================================================================
# Envía una invitación de Supabase Auth que redirige a ESTA aplicación.
#
# Por qué un script y no el botón "Invite user" del panel:
#   El botón del panel envía a la persona a la "Site URL" del proyecto,
#   que puede pertenecer a otra aplicación. Cambiar la Site URL afectaría a
#   esas aplicaciones. Este script usa el endpoint de administración con un
#   redirect_to explícito, sin tocar ninguna configuración global.
#
# Seguridad:
#   - Pide la clave secreta (sb_secret_… o service_role) de forma oculta.
#     No se escribe en disco, ni en el historial, ni en el repositorio.
#   - Ejecútalo solo en tu computadora. No lo automatices en GitHub Actions.
#
# Requisito previo: https://martinvivanco.github.io/navidad/** debe estar en
#   Authentication → URL Configuration → Redirect URLs.
#
# Uso:  ./scripts/invite-participant.sh
# =====================================================================
set -euo pipefail

SUPABASE_URL="https://xfpydxgevlmiqpzljgiu.supabase.co"
REDIRECT_TO="${REDIRECT_TO:-https://martinvivanco.github.io/navidad/}"

command -v curl >/dev/null || { echo "Necesitas curl." >&2; exit 1; }
command -v python3 >/dev/null || { echo "Necesitas python3." >&2; exit 1; }

read -r -p "Correo de la persona a invitar: " EMAIL
if [[ ! "$EMAIL" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; then
  echo "Correo no válido." >&2; exit 1
fi

read -r -s -p "Clave secreta de Supabase (no se mostrará): " SECRET_KEY; echo
[[ -n "$SECRET_KEY" ]] || { echo "Clave vacía." >&2; exit 1; }

BODY=$(EMAIL="$EMAIL" python3 -c 'import json, os; print(json.dumps({"email": os.environ["EMAIL"]}))')
REDIRECT_ENC=$(REDIRECT_TO="$REDIRECT_TO" python3 -c 'import os, urllib.parse; print(urllib.parse.quote(os.environ["REDIRECT_TO"], safe=""))')

echo "Enviando invitación a $EMAIL (redirige a $REDIRECT_TO)…"
# La clave viaja por stdin a curl (-H @-) para que no aparezca en la lista de procesos.
HTTP_CODE=$(printf 'apikey: %s\nAuthorization: Bearer %s\n' "$SECRET_KEY" "$SECRET_KEY" | curl -sS \
  -o /tmp/invite-response.$$ -w '%{http_code}' \
  -X POST "$SUPABASE_URL/auth/v1/invite?redirect_to=$REDIRECT_ENC" \
  -H @- -H 'Content-Type: application/json' \
  --data "$BODY")
unset SECRET_KEY

if [[ "$HTTP_CODE" == "200" ]]; then
  USER_ID=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("id",""))' /tmp/invite-response.$$)
  echo "Invitación enviada. UUID de la cuenta: $USER_ID"
  echo "Siguiente paso: database/admin/register_participants.sql en el SQL Editor."
else
  echo "La invitación falló (HTTP $HTTP_CODE):" >&2
  cat /tmp/invite-response.$$ >&2; echo >&2
  echo "Si dice que el usuario ya existe, usa la opción B del README (enlace de acceso desde la app)." >&2
fi
rm -f /tmp/invite-response.$$

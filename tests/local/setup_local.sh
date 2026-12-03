#!/usr/bin/env bash
# =====================================================================
# Prepara un entorno local de pruebas (NO es Supabase):
#   - base de datos con la simulación de Supabase y las migraciones
#   - tres cuentas de prueba con contraseña (A=martin, B=alison, X=intruso)
#   - la edición 'prueba-2026'
# Después: python3 tests/local/supabase_api_emulator.py 54321
# Uso: PSQL="psql -h /tmp -p 5544 -U postgres" DB=local ./tests/local/setup_local.sh
# =====================================================================
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-"psql -h /tmp -p 5544 -U postgres"}
DB=${DB:-local}
$PSQL -q -c "drop database if exists $DB" -c "create database $DB"
$PSQL -q -d "$DB" -f database/tests/local/supabase_mock.sql >/dev/null
$PSQL -q -d "$DB" -v ON_ERROR_STOP=1 -f database/dist/christmas_install.sql >/dev/null
$PSQL -q -d "$DB" -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, email, encrypted_password, email_confirmed_at) values
 (gen_random_uuid(), 'prueba.martin@example.com', extensions.crypt('clave-prueba-martin', extensions.gen_salt('bf', 10)), now()),
 (gen_random_uuid(), 'prueba.alison@example.com', extensions.crypt('clave-prueba-alison', extensions.gen_salt('bf', 10)), now()),
 (gen_random_uuid(), 'prueba.intruso@example.com', extensions.crypt('clave-prueba-intruso', extensions.gen_salt('bf', 10)), now());
SQL
sed "s/<CORREO_PRUEBA_ROL_MARTIN>/prueba.martin@example.com/; s/<CORREO_PRUEBA_ROL_ALISON>/prueba.alison@example.com/" \
  database/admin/test_exchange_create.sql | $PSQL -q -d "$DB" -v ON_ERROR_STOP=1 >/dev/null
$PSQL -q -d "$DB" -c "update public.christmas_participants set intro_seen_at = now()" >/dev/null
echo "Entorno '$DB' listo. Inicia el emulador con DATABASE_URL apuntando a esta base."

#!/usr/bin/env bash
# Concatena las migraciones en un único script atómico para el SQL Editor.
set -euo pipefail
cd "$(dirname "$0")"
{
  echo "-- El arte de desear · instalación completa (generado por database/build_install.sh)"
  echo "-- Ejecutar UNA vez en Supabase → SQL Editor. Es atómico: si algo falla, no se aplica nada."
  echo "begin;"
  for f in migrations/*.sql; do echo; echo "-- >>> $(basename "$f")"; cat "$f"; done
  echo; echo "commit;"
} > dist/christmas_install.sql
echo "Generado database/dist/christmas_install.sql"

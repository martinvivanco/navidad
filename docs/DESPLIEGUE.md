# Despliegue completo

Recorrido de principio a fin para instalar «El arte de desear» en un proyecto de Supabase y publicarlo en GitHub Pages. Sigue los 10 pasos de la sección 26 del pliego. Cada paso remite a la guía que lo detalla.

**URL de producción:** https://martinvivanco.github.io/navidad/
**Edición de prueba:** https://martinvivanco.github.io/navidad/?edicion=prueba-2026

## Requisitos

- Proyecto de Supabase (puede compartirse con otras apps: nada de lo instalado es global ni destructivo).
- Repositorio público `navidad` en GitHub, con GitHub Pages.
- No hace falta servidor, compilación ni GitHub Actions: el sitio son archivos estáticos con módulos ES.

## Los 10 pasos

| # | Paso | Qué hacer | Detalle |
|---|---|---|---|
| 1 | Migraciones | SQL Editor → `database/dist/christmas_install.sql` (atómico; incluye la migración 07) → `database/admin/verify_install.sql`: filas 1–15 con `ok = true` | Fase 1 §1–2 |
| 2 | Cuentas autorizadas | Authentication → Users → **Add user → Create new user**, con *Auto Confirm User*. Se reutiliza la cuenta de Martin si ya existe | `CUENTAS_Y_AUTENTICACION.md` §3 |
| 3 | Registrar a Martin y Alison | `database/admin/register_participants.sql`, con los correos escritos solo en el editor | Fase 1 §11 |
| 4 | Políticas RLS | Incluidas en el paso 1. Se comprueban con `database/tests/security_tests.sql` (82 comprobaciones, sin dejar rastro) | Fase 1 §3 |
| 5 | Storage | El bucket privado `christmas-private` y sus políticas se crean en el paso 1. No hay que configurar nada a mano | `ARQUITECTURA.md` · Storage |
| 6 | Autenticación | Solo un cambio, y aditivo: añadir la Redirect URL `https://martinvivanco.github.io/navidad/**`. Sin SMTP, la contraseña inicial se asigna con `set_temporary_password.sql` | Fase 1 §9.3 · `CUENTAS_Y_AUTENTICACION.md` |
| 7 | Personajes | Subir `polar.webp`, `sapi.webp` y `copito.webp` a `<exchange_id>/shared/characters/` en Storage | Fase 3 §3 |
| 8 | Subir el código | Contenido de `_para_github` → GitHub → **Add file → Upload files**. `.gitignore` y `.nojekyll` incluidos; si no se arrastran, créalos con **Create new file** | Fase 3 §1 |
| 9 | GitHub Pages | Settings → Pages → *Deploy from a branch* → `main` / `/ (root)` | Fase 1 §9.2 |
| 10 | Verificar con dos dispositivos | Laptop + Android (Alison) + iPhone | `GUIA_VALIDACION_FASE4.md` |

## Configuraciones que requieren información real

| Dato | Dónde se configura | Nunca en el código |
|---|---|---|
| Correo de Martin y de Alison | Supabase Auth (paso 2) y `register_participants.sql` (paso 3), escritos solo en el SQL Editor | ✔ |
| Contraseña temporal de Alison | `set_temporary_password.sql`, en el SQL Editor; se entrega en persona | ✔ |
| Fecha, hora y presupuesto del intercambio | En la propia app, Etapa I «Nuestro acuerdo», confirmados por ambos | ✔ |
| Fotografías de los personajes | Storage privado (paso 7) | ✔ |
| Fotografías de deseos, pistas y recuerdos | Las suben ambos desde la app a Storage privado | ✔ |
| URL y clave publicable de Supabase | `js/config.js`: públicas por diseño. La clave secreta no se usa nunca en el frontend | — |

## Actualizaciones posteriores

- **Código:** sube solo los archivos cambiados con **Upload files**: GitHub reemplaza los que tienen la misma ruta. Pages publica en 1–2 minutos.
- **Caché de GitHub Pages (unos 10 minutos):**
  - En la laptop: recarga con Cmd + Shift + R.
  - En el móvil: cierra la pestaña y vuelve a abrirla.
- **Base de datos:** cada cambio llega como una migración nueva en `database/migrations/`, aditiva y repetible, ejecutada en el SQL Editor. `database/dist/christmas_install.sql` siempre contiene todas, para instalaciones desde cero (`database/build_install.sh`).

## Retirada

- **Solo la edición de prueba:** `database/admin/test_exchange_remove.sql`, más borrar su carpeta en Storage y las cuentas de prueba (Fase 1 §10).
- **Todo:** borrar las tablas `christmas_*`, el esquema `christmas_private`, el bucket `christmas-private` y sus políticas. No se incluye un script automático a propósito, para no ofrecer una operación destructiva en un proyecto compartido. Si algún día lo necesitas, se prepara aparte y con revisión.

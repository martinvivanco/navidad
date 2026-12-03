# El arte de desear
### El secreto bajo nuestro árbol · Weihnachten 2026

> «Dos personas, seis deseos, dos secretos y un mismo árbol bajo el cual encontrarnos».

Experiencia web privada para Martin y Alison: un intercambio de regalos en ocho etapas, con cartas selladas, una elección secreta, pistas programadas y un recuerdo final.

**Stack:** HTML, CSS y JavaScript vanilla (módulos ES) · Supabase (Auth, PostgreSQL, RLS, Storage, Realtime) · GitHub Pages.
**URL:** https://martinvivanco.github.io/navidad/

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 1 · Arquitectura | Modelo de datos, migraciones, RLS, RPC de todas las etapas, Storage, Realtime, autenticación completa, panel con estado real | ✅ Implementada y probada |
| 2 · Experiencia principal | Acuerdo, carta de tres deseos con fotos, sellado con ceremonia, revelación en sobres, elección secreta y reapertura, navegación móvil/escritorio, sincronización en vivo | ✅ Implementada y probada (E2E con dos participantes) |
| 3 · Experiencia enriquecida | Árbol vivo, personajes con imagen, cuenta regresiva, pistas (borrador, revelar, programar), detalle privado, predicción, celebración bilateral, recuerdo final | ✅ Implementada y probada (E2E con dos participantes) |
| 4 · Calidad | Auditoría WCAG 2.2 AA (axe-core) y responsive en 9 resoluciones, rendimiento (carga diferida, precarga), endurecimiento, plan de pruebas, despliegue y puesta en marcha | ✅ Implementada y probada · pendiente la validación en dispositivos físicos |

Las reglas de negocio de **todas** las etapas ya están en la base de datos y probadas. Las fases siguientes construyen la interfaz sobre ellas.

## Instalación

👉 **Fase 1:** [`docs/GUIA_INSTALACION_FASE1.md`](docs/GUIA_INSTALACION_FASE1.md) (instalación, validación con cuentas de prueba, publicación y registro definitivo).
👉 **Fase 2:** [`docs/GUIA_VALIDACION_FASE2.md`](docs/GUIA_VALIDACION_FASE2.md) (publicación y validación con dos dispositivos; sin cambios en la base de datos).
👉 **Fase 3:** [`docs/GUIA_VALIDACION_FASE3.md`](docs/GUIA_VALIDACION_FASE3.md) (publicación, migración 07, fotos de los personajes y validación hasta el recuerdo final).
👉 **Fase 4:** [`docs/GUIA_VALIDACION_FASE4.md`](docs/GUIA_VALIDACION_FASE4.md) (validación en dispositivos reales y **puesta en marcha con Alison**).
📋 **Despliegue completo:** [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md) · **Plan de pruebas:** [`docs/PLAN_DE_PRUEBAS.md`](docs/PLAN_DE_PRUEBAS.md)

Resumen de la Fase 1:

### 1. Base de datos
Supabase → **SQL Editor** → pega y ejecuta `database/dist/christmas_install.sql`.

- Es **atómico**: si algo falla, no se aplica nada.
- Empieza con un **preflight** que aborta si ya existen objetos `christmas_*`, el esquema `christmas_private` o el bucket `christmas-private`.
- No modifica ni elimina nada de otras aplicaciones.

Después ejecuta `database/admin/verify_install.sql` (15 comprobaciones y una fila informativa) y `database/tests/security_tests.sql`, que corre 82 comprobaciones dentro de una transacción que termina en `ROLLBACK` y no deja rastro.

### 2. Autenticación y cuentas
Decisión tomada: **sin servidor de correo**. Las cuentas se crean en el panel y Alison recibe una contraseña temporal (`database/admin/set_temporary_password.sql`) que la app obliga a cambiar en el primer acceso. Detalles y alternativas en [`docs/CUENTAS_Y_AUTENTICACION.md`](docs/CUENTAS_Y_AUTENTICACION.md).

### 2b. Edición de prueba y laboratorio
`database/admin/test_exchange_create.sql` crea la edición aislada `prueba-2026` (la app la abre con `?edicion=prueba-2026`). `tools/laboratorio.html` ejecuta contra Supabase real el ciclo completo con tres sesiones (A, B e intruso) y comprueba API, RLS, Storage, Realtime y reglas.

### 3. Publicación
1. Sube el contenido de esta carpeta a la raíz de `martinvivanco/navidad` (rama `main`).
2. GitHub → **Settings → Pages → Build and deployment** → *Deploy from a branch* → `main` / `(root)`.
3. Espera a que aparezca la URL y verifica con dos dispositivos (ver la guía de cuentas, paso 5).

No hace falta GitHub Actions: el sitio es estático y no tiene paso de compilación. `.nojekyll` evita que Jekyll procese los archivos.

### Probar en local
```bash
cd ~/Documents/Navidad && python3 -m http.server 8080 --bind 127.0.0.1
# App:          http://localhost:8080/?edicion=prueba-2026
# Laboratorio:  http://localhost:8080/tools/laboratorio.html
```

## Estructura
```
index.html  .nojekyll  README.md
css/        tokens · base · components · screens · stages · phase3 · animations
js/         app · config · supabase-client · auth · api · errors · router · ui · time · images · dialog · effects · icons · characters · tree · clue-news · views/ · vendor/
assets/     fonts/ (OFL) · icons/
database/
  migrations/   00 preflight · 01 esquema · 02 helpers · 03 RPC · 04 RLS · 05 Storage · 06 Realtime + edición 2026 · 07 privacidad del motivo de reapertura
  dist/         christmas_install.sql (todas las migraciones, atómico)
  admin/        verify_install · register_participants · set_temporary_password · test_exchange_create/reset/remove/celebrate_today
  tests/        security_tests.sql (Supabase o local) · local/ (simulación de Supabase, Storage, concurrencia)
tests/e2e/      auth_flow_test.py · lab_test.py · phase2_flow_test.py · phase3_flow_test.py · hardening_test.py · quality_audit.py (Playwright)
tests/local/    supabase_api_emulator.py · setup_local.sh · fixture_phase3.sql · fixture_complete.sql (entorno local de ensayo)
tools/          laboratorio.html (validación contra Supabase real)
scripts/        invite-participant.sh
docs/           GUIA_INSTALACION_FASE1.md · GUIA_VALIDACION_FASE2/3/4.md · DESPLIEGUE.md · PLAN_DE_PRUEBAS.md · ARQUITECTURA.md · CUENTAS_Y_AUTENTICACION.md
```

Detalles en [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Seguridad (resumen)

- La clave `sb_publishable_…` es pública por diseño. Nunca se sube una clave secreta, correos, contraseñas ni UUID de usuarios.
- RLS activado en las 12 tablas. Sin escrituras directas: solo RPC `SECURITY DEFINER` con `search_path = ''`.
- Deseos privados hasta el doble sellado; elección secreta invisible para el receptor incluso con su propia sesión y peticiones directas; pistas programadas bloqueadas según la hora del servidor.
- Storage privado con políticas restrictivas que resisten políticas amplias de otras apps.
- CSP estricta, sin `innerHTML` con datos de usuario y enlaces limitados a `https:`.

## Verificación realizada

| Prueba | Resultado |
|---|---|
| `security_tests.sql`: privacidad, reglas de negocio, intrusos, escrituras directas, contraseña temporal, motivo de reapertura privado | 82/82 |
| `verify_install.sql` sobre instalación limpia (y detecta permisos/RLS alterados a propósito) | 15/15 |
| Control: abrir a propósito la política de deseos hace fallar la batería | Detectado |
| `storage_policy_tests.sql`: políticas reales con políticas ajenas hostiles | 11/11 |
| `concurrency_test.sh`: sellados simultáneos | 20/20 |
| E2E en Chrome (Supabase simulado): login, invitación, enlace caducado, intruso, sesión expirada, sin conexión, teclado, contraseña temporal, edición de prueba, 9 resoluciones de 320 a 1920 px | 84/84 |
| Laboratorio contra el emulador local de la API (Postgres real + RLS + Storage) | 91/91 (+1 aviso: Realtime no emulado) |
| **Fase 2** · E2E con dos participantes (móvil + escritorio) sobre Postgres real con RLS: acuerdo, carta, fotos, borradores locales, reordenar, sellar/deshacer, sobres, elección, reapertura, privacidad en la interfaz, foco y accesibilidad básica, 320–1440 px | 62/62 |
| **Fase 3** · E2E con dos participantes + un segundo dispositivo con reloj simulado: árbol y alternativa textual, objetivos táctiles de 44 px, cuenta regresiva, detalle privado, pistas (borrador, https, programar en pasado/futuro, volver a borrador, imagen privada, revelar), pista programada que llega sola, predicción, celebración (bloqueo, confirmar, retirar, completar), revelación final única por dispositivo, recuerdo con foto (vista de solo lectura y edición), barra de secciones fija, solo lectura tras completar | 103/103 |
| **Fase 4** · `hardening_test.py`: sesión persistente, carga diferida, sin conexión, iframe ajeno | 7/7 |
| **Fase 4** · `quality_audit.py`: axe-core WCAG 2.2 AA (151 ejecuciones), 675 vistas en 9 resoluciones, objetivos táctiles ≥ 44 px, foco visible, movimiento reducido, CLS | 0 hallazgos |
| Scripts de administración: registro, contraseña temporal, edición de prueba (crear/reiniciar/eliminar), protección contra registrar cuentas de prueba como reales | OK |

Fases 1 a 3 validadas en Supabase real y en dispositivos físicos. Pendiente: la validación de la Fase 4 en Android (Chrome) y la puesta en marcha con las cuentas reales ([`docs/GUIA_VALIDACION_FASE4.md`](docs/GUIA_VALIDACION_FASE4.md)).

# Plan de pruebas

Cubre los criterios de aceptación del pliego (secciones 21, 22, 23 y 27). Cada criterio indica **cómo** se comprueba y **dónde**.

- **Automático:** se ejecuta en local, sobre Postgres real con las migraciones, RLS y Storage, más un emulador de la API de Supabase. Lo puede repetir cualquiera, sin cuentas reales.
- **Laboratorio:** `tools/laboratorio.html`, contra el Supabase real, con la edición de prueba.
- **Manual:** dos personas con dispositivos físicos, siguiendo la tabla de la guía correspondiente.

## Baterías

| Batería | Qué cubre | Resultado |
|---|---|---|
| `database/tests/security_tests.sql` | Privacidad y reglas de negocio de todas las etapas; intrusos, escrituras directas, contraseña temporal. Se revierte al terminar | 82/82 |
| `database/admin/verify_install.sql` | RLS, privilegios, funciones, Storage, Realtime y la edición real | 15/15 |
| `database/tests/local/storage_policy_tests.sql` | Políticas de Storage frente a políticas amplias de otras apps | 11/11 |
| `database/tests/local/concurrency_test.sh` | Sellados simultáneos de ambos participantes | 20/20 |
| `tests/e2e/auth_flow_test.py` | Acceso, invitación, enlaces caducados, intruso, sesión expirada, sin conexión, contraseña temporal, 9 resoluciones | 84/84 |
| `tests/e2e/lab_test.py` (= laboratorio) | Recorrido completo por la API con tres cuentas: A, B e intruso | 91/91 |
| `tests/e2e/phase2_flow_test.py` | Etapas I–V con dos participantes (móvil + escritorio) | 62/62 |
| `tests/e2e/phase3_flow_test.py` | Etapas VI–VIII y recuerdo, con dos participantes y un tercer dispositivo con reloj simulado | 103/103 |
| `tests/e2e/hardening_test.py` | Persistencia de la sesión, carga diferida, sin conexión, protección contra iframes | 7/7 |
| `tests/e2e/quality_audit.py` | axe-core (WCAG 2.2 AA), 9 resoluciones, objetivos táctiles, foco visible, movimiento reducido y estabilidad visual en 4 estados × 2 personas × todas las vistas | 0 hallazgos |

## Criterios del pliego (sección 27)

| Criterio | Cómo se comprueba | Dónde |
|---|---|---|
| Inicio de sesión de Martin y de Alison | Saludo propio desde la base de datos | auth · lab · Fase 1 paso 7 (manual) |
| Rechazo de usuarios no autorizados | Cuenta válida de otra app → «puerta privada»; sin datos por API | auth · lab · security_tests |
| Creación de tres deseos y edición de borradores | Guardar, editar, reordenar, recuperar borrador tras recargar | phase2 |
| Validación de campos | Campos vacíos, precio, URL sin https, presupuesto, longitudes | phase2 · phase3 · security_tests |
| No se puede sellar una carta incompleta | Botón bloqueado con motivo; la RPC lo rechaza | phase2 · security_tests |
| Privacidad de los deseos antes del doble sellado | RLS: 0 filas de la pareja; la interfaz muestra un sobre sin datos | security_tests · lab · phase2 |
| Revelación tras el doble sellado | Ceremonia, sobres y fotos privadas visibles | phase2 · lab |
| Bloqueo de edición tras la revelación | La RPC rechaza editar o deshacer el sellado | security_tests |
| Elección de un único regalo | Un registro por persona; elegir otro requiere reabrir | security_tests · phase2 |
| Privacidad de la elección, también por API con otra sesión | RLS por autor; el estado compartido no contiene el deseo elegido | security_tests · lab |
| Publicación de pistas | Borrador, revelar ahora, programar, volver a borrador, borrar | phase3 · security_tests |
| Desbloqueo temporal de pistas programadas | Hora del servidor; aparece sola sin aviso previo | phase3 (reloj simulado) · security_tests · Fase 3 paso 14 |
| Persistencia al cerrar y reabrir el navegador | La sesión se restaura sin volver a entrar | hardening |
| Sincronización entre dos dispositivos | Realtime (pulso sin datos) + comprobación cada 60 s + al volver a la pestaña | Fases 2 y 3, pasos marcados «sin recargar» (manual) |
| Manejo de pérdida de conexión | Aviso visible, formularios intactos, sin falso éxito, reintento | auth (sin conexión) · hardening · Fase 2 |
| Actualización del árbol | Luces, adornos, regalos, pistas y estrella según el estado | phase3 · quality_audit |
| Confirmación bilateral del intercambio | Una confirmación no completa; se puede retirar; la segunda completa | phase3 · security_tests · lab |
| Revelación final | Ceremonia una sola vez por dispositivo | phase3 |
| Persistencia del recuerdo | Palabras y foto guardadas, visibles para ambos, editables | phase3 · lab |
| Chrome Android y navegador de laptop | Diseño probado en 9 resoluciones; validación física | quality_audit · Fase 4 (manual) |
| Sin desbordamientos horizontales | Todas las vistas en 9 resoluciones | quality_audit · auth |
| Teclado y pantalla táctil | Foco visible en todo elemento enfocable; objetivos ≥ 44 px | quality_audit · Fase 4 (manual) |

## Casos límite (sección 27)

| Caso | Comportamiento | Dónde |
|---|---|---|
| Ambos actúan a la vez | Bloqueo `FOR UPDATE` del intercambio; sin estados inconsistentes | concurrency_test |
| Editar un deseo sellado | `christmas:letter_sealed` | security_tests |
| Elegir un regalo que no es de la pareja | `christmas:cannot_choose_own_wish` | security_tests · lab |
| Modificar manualmente una solicitud | Sin INSERT/UPDATE/DELETE directos; las RPC validan la pertenencia | security_tests · lab |
| Presupuesto aún no confirmado | No se puede sellar (`config_not_confirmed`) | security_tests |
| Pista programada aún no disponible | Invisible por RLS, incluida su imagen | security_tests · phase3 |
| Recargar durante una operación | Cada RPC es atómica (todo o nada). El texto del deseo se conserva como borrador local; la vista se reconstruye desde el servidor | phase2 (borrador) · diseño |
| Sesión expirada | Vuelve al acceso con un mensaje claro | auth |
| Supabase no disponible | «Nuestros mensajeros han perdido momentáneamente la señal…», sin perder lo escrito | auth · hardening |

## Seguridad (sección 21)

Todos los puntos están cubiertos por `security_tests.sql` y el laboratorio, más:

- **HTML sin sanitizar:** la interfaz nunca usa `innerHTML` con datos. `h()` rechaza propiedades peligrosas (revisión de código).
- **Enlaces externos:** solo `https:`, en el cliente y en la base de datos (`clean_url`), y se abren con `rel="noopener noreferrer"`.
- **Imágenes:** máximo 5 MB, solo WebP, JPEG o PNG (bucket) y rutas validadas en cada RPC.
- **Iframes ajenos:** la app no se muestra dentro de otra página (hardening).
- **Dependencias:** `@supabase/supabase-js` 2.120.0, la última versión, con `npm audit` sin vulnerabilidades. No hay otras dependencias en tiempo de ejecución.

## Cómo repetir las pruebas automáticas

```bash
# Postgres local en el puerto 5544 (ver tests/local/setup_local.sh)
./tests/local/setup_local.sh
DATABASE_URL="postgresql://postgres@/local?host=/tmp&port=5544" python3 tests/local/supabase_api_emulator.py 54321 &
(cd <carpeta que contiene navidad/> && python3 -m http.server 8080) &

CHROME_PATH=/usr/bin/google-chrome python3 tests/e2e/auth_flow_test.py
python3 tests/e2e/lab_test.py
python3 tests/e2e/phase2_flow_test.py

psql … -d local -f tests/local/fixture_phase3.sql
python3 tests/e2e/phase3_flow_test.py

python3 tests/e2e/hardening_test.py
npm i axe-core@4 && AXE_PATH=node_modules/axe-core/axe.min.js python3 tests/e2e/quality_audit.py
```

Las pruebas E2E que necesitan datos (`phase2`, `phase3`, `lab`, `hardening`) empiezan con `setup_local.sh`. `quality_audit.py` prepara sus propios estados.

## Lo que solo puede validarse a mano

Requiere cuentas reales y dispositivos físicos, en `docs/GUIA_VALIDACION_FASE4.md`:

- sincronización en vivo real (WebSocket de Supabase)
- teclado virtual y barras del navegador en Android e iOS
- rendimiento en red móvil
- lector de pantalla (TalkBack o VoiceOver)

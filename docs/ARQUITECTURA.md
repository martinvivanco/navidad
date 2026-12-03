# Arquitectura

## Principios

1. **El frontend no es un mecanismo de seguridad.** El repositorio es público: toda regla crítica vive en PostgreSQL.
2. **Escrituras solo por RPC.** Ninguna tabla concede `INSERT/UPDATE/DELETE` a `anon` ni a `authenticated`. Cada transición es una función transaccional que valida identidad, etapa y datos.
3. **Lecturas con RLS.** Las tablas son legibles solo a través de políticas que dependen de `auth.uid()` y del estado del intercambio.
4. **Identidad desde el token.** Ninguna función acepta un `user_id` del cliente.
5. **Proyecto compartido.** Todo usa el prefijo `christmas_` o el esquema `christmas_private`, nada se elimina, y Storage se protege también frente a políticas amplias de otras apps.

## Modelo de datos

```mermaid
erDiagram
  auth_users ||--o{ christmas_participants : "user_id (autorización)"
  christmas_exchanges ||--|{ christmas_participants : "2 por edición"
  christmas_exchanges ||--|| christmas_exchange_pulse : "Realtime"
  christmas_participants ||--o| christmas_configuration_confirmations : "confirma versión N"
  christmas_participants ||--o| christmas_letters : "sellado"
  christmas_participants ||--o{ christmas_wishes : "máx. 3"
  christmas_participants ||--o| christmas_selections : "elige 1"
  christmas_wishes ||--o{ christmas_selections : "deseo de la pareja"
  christmas_participants ||--o{ christmas_clues : "máx. 1 por tipo (3)"
  christmas_participants ||--o| christmas_predictions : ""
  christmas_wishes ||--o{ christmas_predictions : "deseo propio"
  christmas_participants ||--o| christmas_secret_details : "privado"
  christmas_participants ||--o| christmas_completion_confirmations : ""
  christmas_participants ||--o| christmas_memories : ""
```

| Tabla | Propósito | Quién lee |
|---|---|---|
| `christmas_exchanges` | Edición, configuración versionada e hitos (`letters_revealed_at`, `completed_at`) | Participantes |
| `christmas_participants` | Autorización por UUID. Rol `martin`/`alison` único por edición | Participantes (sin la columna `user_id`: consultar siempre con columnas explícitas, porque `select=*` la incluye y la consulta se deniega) |
| `christmas_configuration_confirmations` | Confirmación de una versión concreta de la configuración | Participantes |
| `christmas_letters` | Fecha de sellado | Participantes |
| `christmas_wishes` | Tres deseos con posición visual 1–3 | Autor siempre; la pareja solo tras el doble sellado |
| `christmas_selections` | Elección secreta | Solo su autor hasta completar |
| `christmas_clues` | Pistas; `release_at` nulo = borrador | Autor siempre; la pareja solo si `release_at <= now()` del servidor |
| `christmas_predictions` | Qué deseo propio cree cada uno que recibirá | Autor; ambos tras completar |
| `christmas_secret_details` | «El detalle que no pediste» | Solo el autor, siempre |
| `christmas_completion_confirmations` | Confirmación bilateral de la celebración | Participantes |
| `christmas_memories` | Reflexión y foto final | Autor; ambos tras completar |
| `christmas_exchange_pulse` | Contador de revisión para Realtime, sin datos | Participantes |

### Ajustes respecto a la propuesta inicial

- **`christmas_letters` (nueva):** separa el estado de sellado de la tabla de autorización.
- **`christmas_secret_details` (nueva):** el «detalle» necesita un lugar privado que no comparta políticas con nada visible.
- **`christmas_exchange_pulse` (nueva):** Realtime solo publica esta tabla, sin datos privados. Ninguna tabla con secretos entra en la publicación, así que Realtime no puede filtrar información.
- **Claves foráneas compuestas `(id, exchange_id)`:** impiden mezclar filas de ediciones distintas, y el modelo admite futuras navidades.
- **La configuración vive en `christmas_exchanges` con `config_version`:** cada propuesta incrementa la versión y las confirmaciones solo valen para la versión vigente. Así «modificar invalida confirmaciones previas» queda garantizado por construcción.

## Máquina de estados (calculada en el servidor)

```
configuration → wishes → selection → preparation → celebration → memories
```

| Etapa | Condición |
|---|---|
| `configuration` | Sin configuración confirmada por ambos y sin cartas selladas |
| `wishes` | Configuración confirmada y cartas aún no reveladas |
| `selection` | Ambas cartas selladas (`letters_revealed_at`), y faltan elecciones |
| `preparation` | Ambas elecciones confirmadas, antes del día de la celebración (America/Lima) |
| `celebration` | Desde las 00:00 del día acordado |
| `memories` | Ambos confirmaron la celebración (`completed_at`) |

## Concurrencia

Toda RPC que cambia el estado empieza con `SELECT … FOR UPDATE` sobre la fila del intercambio. Si Martin y Alison sellan a la vez, la segunda transacción espera y ve el sellado de la primera, de modo que la revelación se activa exactamente una vez. `database/tests/local/concurrency_test.sh` lo verifica con 20 sellados simultáneos.

## Storage

Bucket privado `christmas-private` (5 MB, WebP/JPEG/PNG):

```
{exchange_id}/{participant_id}/wishes/{uuid}.webp
{exchange_id}/{participant_id}/clues/{uuid}.webp
{exchange_id}/{participant_id}/memories/{uuid}.webp
{exchange_id}/shared/characters/{polar|sapi|copito}.webp
```

En Postgres las políticas permisivas se combinan con OR: una política amplia de otra app («authenticated lee todo») abriría también este bucket. Por eso se añaden **políticas restrictivas** (combinadas con AND) que solo actúan sobre `christmas-private`; para los demás buckets valen `true` y no cambian nada. Probado en `database/tests/local/storage_policy_tests.sql` con políticas hostiles simuladas.

Una imagen ajena solo es legible si un registro visible la referencia: deseo tras la revelación, pista ya publicada o recuerdo tras completar.

## Frontend

```
index.html               CSP estricta, sin scripts inline, noindex
css/tokens.css           paleta, tipografía fluida, espaciado, movimiento
css/base.css             reset, accesibilidad, áreas seguras
css/components.css       papel, sello de cera, botones, campos, árbol, avisos
css/screens.css          composición de pantallas (mobile-first, breakpoints por bloque)
css/phase3.css           árbol vivo, pistas, encuentro, recuerdo e impresión
css/animations.css       animaciones; todas respetan prefers-reduced-motion
js/config.js             URL y clave publishable (públicas por diseño)
js/supabase-client.js    cliente único (implicit flow, storageKey propio)
js/auth.js               login, invitación, recuperación, contraseña, logout
js/api.js                RPC con traducción de errores, deduplicación, Realtime
js/errors.js             errores técnicos → mensajes comprensibles
js/router.js             enrutado por hash (compatible con /navidad/)
js/ui.js                 creación de DOM segura (sin innerHTML), foco, formularios
js/app.js                arranque, guardas de ruta, orquestación
js/time.js               fechas en America/Lima (UTC−05:00)
js/images.js             optimización (1600 px, WebP), subida privada y URLs firmadas
js/dialog.js             diálogos modales accesibles (<dialog>), acción con reintento
js/effects.js            ceremonias (sello de cera, secreto protegido)
js/icons.js              iconos SVG de línea
js/clue-news.js          novedades de pistas por dispositivo (módulo ligero para el inicio)
js/characters.js         retratos de Polar, Sapi y Copito desde Storage privado (con respaldo)
js/tree.js               árbol vivo: modelo desde el estado compartible, SVG, puntos pulsables y texto alternativo
js/views/shell.js        cabecera y navegación (barra inferior en móvil)
js/views/configuration.js  Etapa I · acuerdo
js/views/my-letter.js      Etapas II–III · carta, fotos, borradores, sellado
js/views/partner-letter.js Etapa IV · sobres
js/views/selection.js      Etapas V y VII · elección secreta, reapertura y detalle privado
js/views/clues.js          Etapa VI · pistas (borrador, revelar, programar)
js/views/encounter.js      Etapa VIII · fecha, cuenta regresiva, predicción y celebración bilateral
js/views/memories.js       Recuerdo final
js/views/countdown.js      cuenta regresiva con el reloj del servidor
js/views/photo-picker.js   selector de foto privada (pistas y recuerdo)
js/views/*.js            resto de pantallas
js/vendor/               supabase-js 2.120.0 empaquetado (sin CDN)
assets/fonts/            Cormorant Garamond, DM Sans, Pinyon Script (OFL, autoalojadas)
```

Decisiones:

- **Una sola fuente de estado:** cada vista recibe el estado de `christmas_get_state()` y lo vuelve a pedir tras cada acción (sin reutilizar peticiones anteriores a la acción). La sincronización en vivo re-renderiza la vista actual, salvo que haya un formulario a medias o un diálogo abierto: en ese caso avisa y espera.
- **Borradores locales:** el texto de un deseo se guarda en `localStorage` mientras se escribe y se borra al guardarlo en el servidor.
- **Reordenar con botones, no arrastrando:** accesible con teclado y lector de pantalla, y cómodo en pantallas táctiles.

- **Sin CDN:** supabase-js y las fuentes se sirven desde el propio sitio. La CSP solo permite `'self'` y el dominio de Supabase.
- **`h()` en lugar de `innerHTML`:** todo texto de usuario entra como nodo de texto, y los enlaces solo aceptan `https:` o rutas internas.
- **Media queries por componente** en vez de un `responsive.css` aparte: cada bloque declara su comportamiento junto a sus estilos base, lo que evita reglas dispersas.

## Fase 3 · decisiones

- **Navegación en cinco secciones** (Inicio · Cartas · Elección · Pistas · Encuentro/Recuerdo). Cinco es el máximo cómodo en una barra inferior táctil. «Mi carta» y «Su carta» comparten sección con un selector, y el acuerdo vive dentro de Encuentro.
- **Reloj del servidor:** `christmas_get_state` devuelve `server_now` y el cliente calcula su desfase (`syncServerClock`). Cuentas regresivas y estados de las pistas usan `serverNow()`; la decisión real (RLS de pistas, apertura de la celebración) siempre la toma el servidor.
- **Comprobación silenciosa cada 60 s:** programar una pista no emite ninguna señal en tiempo real (el receptor no debe saber que existe). Al llegar su hora, la app la descubre porque cambia el estado compartible (`clues_released`); solo redibuja si la huella del estado, sin `server_now`, cambió. Al volver a la pestaña se redibuja siempre, porque en móvil el WebSocket suele cortarse en segundo plano.
- **Árbol:** solo usa estados compartibles. Los elementos interactivos son botones HTML de 44 px superpuestos al SVG, accesibles por teclado y lector de pantalla, con una lista textual equivalente. La información no depende del color: cada adorno lleva la inicial de su dueño.
- **Revelación final única:** la ceremonia del árbol se muestra la primera vez que cada dispositivo ve el intercambio completado, tanto si lo confirma uno mismo como si llega en vivo. Se recuerda en `localStorage` por intercambio, participante y fecha de cierre.
- **Migración 07:** tras completar, ambos leen las elecciones; la columna `reopen_reason` deja de ser legible por la API (permisos por columna). Las RPC `SECURITY DEFINER` no se ven afectadas. Consultas sobre `christmas_selections` con columnas explícitas, nunca `select('*')`.
- **Personajes:** las fotos personales no están en el repositorio público. Se piden con URL firmada a `{exchange_id}/shared/characters/` y el fallo se guarda en caché para no repetir peticiones. Sin foto, se muestra la inicial.

## Fase 4 · decisiones

- **Carga diferida:** el arranque solo incluye el acceso, el marco y el inicio. Las demás secciones se importan con `import()` la primera vez que se visitan y se precargan en un momento de calma tras la primera vista (`requestIdleCallback`). Si un módulo no llega por falta de conexión, se muestra el mensaje de los mensajeros con «Reintentar».
- **`modulepreload`** para los módulos del arranque (incluido supabase-js): se descargan en paralelo en lugar de descubrirse en cascada.
- **Sin minificación ni compilación**, a propósito: el sitio se publica subiendo archivos por la web de GitHub, y GitHub Pages ya sirve todo comprimido. supabase-js va minificado (≈ 60 KB comprimido).
- **Clickjacking:** GitHub Pages no permite la cabecera `frame-ancestors` (y en `<meta>` no tiene efecto). Si la app detecta que está dentro de un marco, solo muestra un enlace para abrirla directamente.
- **Contraste:** `--c-gold-strong` pasa a `#735722` (5,6:1 sobre marfil y 4,8:1 sobre su sombra) tras la auditoría con axe-core.
- **Animación de entrada con `backwards`:** una animación de `transform` que sigue «en efecto» convierte al elemento en contenedor de los `position: fixed`. Por eso la barra de navegación no se anima nunca.

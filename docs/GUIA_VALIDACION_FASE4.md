# Guía de la Fase 4 · Calidad y puesta en marcha

La Fase 4 no añade pantallas. Revisa todo lo construido con criterios de calidad, corrige lo encontrado y deja preparada la puesta en marcha real con Alison.

**Qué se hizo:**

- **Accesibilidad:** auditoría automática con axe-core (WCAG 2.2 AA) en todas las vistas, en 4 estados del intercambio y para las dos personas. Se corrigieron:
  - el contraste del dorado sobre papel
  - tres objetivos táctiles por debajo de 44 px: la marca de la cabecera, los enlaces dentro de avisos y la casilla del detalle

  Además, todo elemento enfocable con el teclado muestra un indicador visible, y con «reducir movimiento» no queda ninguna animación larga.
- **Responsive:** las 9 resoluciones del pliego (320 × 568 a 1920 × 1080) en todas las vistas, sin desbordamiento horizontal. Hay capturas de referencia a 360 y 1440 px.
- **Rendimiento:**
  - Las secciones secundarias (cartas, elección, pistas, encuentro, recuerdo) se cargan bajo demanda; la pantalla de acceso ya no las descarga.
  - Tras mostrar la primera vista, se precargan en segundo plano, así que la navegación es inmediata.
  - Los módulos del arranque se precargan en paralelo.
  - No hay saltos visuales medibles (CLS ≈ 0).
- **Seguridad:**
  - La app no se muestra dentro de un iframe de otro sitio (protección contra *clickjacking*: GitHub Pages no permite enviar esa cabecera).
  - Se comprobó que la sesión persiste al cerrar el navegador.
  - Se comprobó el mensaje correcto cuando una sección no llega por falta de conexión.
  - La librería de Supabase está en su última versión, sin vulnerabilidades conocidas.
- **Documentación:**
  - `docs/PLAN_DE_PRUEBAS.md`: cada criterio del pliego con su prueba
  - `docs/DESPLIEGUE.md`: los 10 pasos y los datos reales pendientes
  - esta guía

**No hay cambios en Supabase.**

**Tiempo estimado:** 30 minutos de validación y 20 de puesta en marcha.

---

## 1 · Publicar en GitHub

La carpeta `Navidad/_cambios_fase4` contiene solo los archivos nuevos o modificados, con sus carpetas. Arrastra su **contenido** a **Add file → Upload files** y confirma.

Para subir todo, `_para_github` también está actualizada.

✅ **Verificación:** recarga ignorando la caché. La pantalla de acceso se ve igual que antes, y el dorado de los textos pequeños sobre papel queda un poco más oscuro.

---

## 2 · Validación en dispositivos reales (edición de prueba)

Con `…/navidad/?edicion=prueba-2026`. Si la edición está completada, reiníciala con `database/admin/test_exchange_reset.sql` y avanza hasta la Etapa V, o valida sobre el estado actual: la mayoría de los pasos no dependen de la etapa.

### Android · Chrome (el navegador de Alison)
Si no tienes un Android a mano, haz esta parte con el teléfono de Alison antes de registrarla, con la cuenta de prueba B.

| # | Acción | ✅ Esperado |
|---|---|---|
| 1 | Entrar con B | La barra de secciones queda fija abajo y a lo ancho, también al desplazarse hasta el final |
| 2 | Mi carta → escribir un deseo con el teclado abierto | El teclado no tapa **Guardar**; la barra de secciones se oculta mientras escribes |
| 3 | Añadir una foto **con la cámara** | Se optimiza y se sube; se ve al guardar |
| 4 | Girar el teléfono | Nada se corta ni desborda |
| 5 | Botón «Atrás» de Android | Vuelve a la sección anterior de la app |
| 6 | Modo avión → editar un deseo → **Guardar** | Franja «sin conexión» y mensaje de los mensajeros; lo escrito sigue ahí |
| 7 | Quitar el modo avión → **Guardar** | Se guarda; sin duplicados |
| 8 | Menú ⋮ → **Añadir a pantalla principal** | Acceso directo; al abrirlo, la sesión sigue iniciada |

### iPhone · Safari y laptop
| # | Acción | ✅ Esperado |
|---|---|---|
| 9 | iPhone: recorrer las 5 secciones hasta el final de cada una | La página termina donde acaba el contenido, sin zona en blanco infinita |
| 10 | Laptop: navegar solo con **Tab**, **Enter** y **Escape** por Inicio, Pistas y un diálogo | Siempre se ve dónde está el foco; Escape cierra los diálogos |
| 11 | Laptop, Chrome → DevTools → Network → **Slow 4G** → recargar | Indicador de carga discreto; nada salta de sitio al terminar |
| 12 | *(Opcional)* Safari o Edge en la laptop | Mismo aspecto y funcionamiento |
| 13 | *(Opcional)* TalkBack (Android) o VoiceOver (iPhone) en Inicio | Lee el saludo, el siguiente paso y, en «Qué hay en nuestro árbol», cada elemento con su estado |

Si algo no coincide, envíame una captura y el número de paso.

---

## 3 · Puesta en marcha real

Hazlo cuando quieras empezar de verdad. La edición real es `weihnachten-2026` y se abre **sin** `?edicion=…`.

| # | Paso | ✅ Esperado |
|---|---|---|
| 1 | **Tu cuenta:** reutiliza la tuya si ya existe en el proyecto; si no, Authentication → Users → **Add user → Create new user** con tu correo real y *Auto Confirm User* | — |
| 2 | **Cuenta de Alison:** **Add user → Create new user**, con su correo, una contraseña aleatoria y *Auto Confirm User* | — |
| 3 | SQL Editor → `database/admin/register_participants.sql` con ambos correos, escritos solo en el editor | Dos filas: `martin · Willkommen, Martin` y `alison · Willkommen, meine Liebe` |
| 4 | SQL Editor → `database/admin/set_temporary_password.sql` con el correo de Alison y una contraseña temporal (al menos 12 caracteres) | Una fila: `weihnachten-2026 · alison · Alison · true` (cambio obligatorio pendiente) |
| 5 | Si no lo hiciste en la Fase 3: fotos de los personajes en `<id de weihnachten-2026>/shared/characters/` | — |
| 6 | SQL Editor → `database/admin/verify_install.sql` | Filas 1–15 con `ok = true`; la 13 con «versión de configuración = 0»; la 16 con `weihnachten-2026: alison = Alison, martin = Martin` |
| 7 | Laptop: https://martinvivanco.github.io/navidad/ con tu cuenta | «Willkommen, Martin», introducción, sin franja de edición de prueba |
| 8 | **Nuestro encuentro → Ver nuestro acuerdo → Proponer**: fecha, hora y presupuesto reales | Propuesta enviada |
| 9 | En el Android de Alison: la misma dirección; ella entra con la contraseña temporal | Le pide elegir su propia contraseña y luego ve «Willkommen, meine Liebe» |
| 10 | Alison confirma el acuerdo | En tu laptop, sin recargar, «Acuerdo confirmado por ambos»; las luces del árbol se encienden |

### Limpieza de la edición de prueba
Las cuentas de prueba tienen contraseñas que conoces y que han circulado por las pruebas, así que conviene borrarlas cuando la edición real esté en marcha (Fase 1 §10):

1. Storage → `christmas-private` → borra la carpeta del `exchange_id` de prueba.
2. SQL Editor → `database/admin/test_exchange_remove.sql`.
3. Authentication → Users → borra las cuentas A, B y X.
4. `verify_install.sql` → filas 1–15 en `true`; la 16 solo con `weihnachten-2026`.

---

## 4 · Durante diciembre

| Situación | Qué hacer |
|---|---|
| Alison olvida su contraseña | Repite `set_temporary_password.sql` con una nueva temporal |
| Una pantalla se ve como antes de una actualización | Recargar ignorando la caché o cerrar y reabrir la pestaña: GitHub Pages guarda unos 10 minutos |
| La fecha del encuentro cambia | Cualquiera propone un acuerdo nuevo y el otro lo confirma (el presupuesto queda fijo tras sellar la primera carta) |
| El regalo elegido ya no está disponible | **Elección → ¿Surgió un problema de disponibilidad? → Reabrir mi elección** |
| La app no carga los datos | Revisa en el panel que el proyecto de Supabase esté activo: en el plan gratuito, Supabase puede pausar proyectos sin actividad durante unos días |

## 5 · Después de Navidad

El recuerdo queda guardado en Supabase y ambos pueden volver a verlo en **Recuerdo**. Para tener una copia propia:

- **Textos:** Table Editor → `christmas_memories` y `christmas_wishes` → **Export → CSV**.
- **Fotos:** Storage → `christmas-private` → carpeta de `weihnachten-2026` → descarga.

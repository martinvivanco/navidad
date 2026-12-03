# Guía de publicación y validación · Fase 3

La Fase 3 completa la experiencia:

- **Navegación en cinco secciones:** Inicio · Cartas · Elección · Pistas · Encuentro. Tras la celebración, Encuentro pasa a ser **Recuerdo**.
- **Árbol vivo en el inicio.** Refleja lo que ya ocurrió, sin revelar secretos:
  - luces: el acuerdo
  - adornos con inicial: las cartas selladas
  - regalos: las elecciones
  - estrellitas: las pistas reveladas
  - estrella: el encuentro

  Cada elemento se puede tocar para leer un mensaje de Polar, Sapi o Copito, y debajo hay una descripción en texto.
- **Polar, Sapi y Copito con sus fotos,** desde Storage privado. Mientras no subas las fotos, se muestra la inicial.
- **Cuenta regresiva** con la hora del servidor, en hora de Lima.
- **Etapa VI · Rincón de las pistas:**
  - hasta tres pistas por persona: una canción, un fragmento visual y un acertijo
  - cada pista puede quedarse en borrador, revelarse al momento o programarse
  - las pistas recibidas se descubren tocándolas
- **Etapa VII · «El detalle que no pediste»:** una marca y una nota privadas, dentro de *Elección*.
- **Etapa VIII · Nuestro encuentro:**
  - fecha y cuenta regresiva
  - cómo va la preparación
  - predicción privada
  - confirmación de la celebración por ambos, que pueden retirarla
- **Recuerdo final, «Nuestra pequeña Navidad — 2026»:**
  - qué eligió cada uno y las predicciones (sin puntos ni ganadores)
  - las dos cartas con el deseo elegido marcado
  - las pistas
  - las palabras y una foto de cada uno
  - la frase final

**Cambios en Supabase (pequeños, no destructivos):**

| | Qué | Por qué |
|---|---|---|
| A | Ejecutar `database/migrations/20261203120000_christmas_07_selection_reason_privacy.sql` | Tras la celebración ambos pueden leer las elecciones. El motivo opcional de una reapertura («está agotado») se prometió privado: esta migración retira el permiso de leer esa columna. Solo cambia permisos de una tabla `christmas_*`: no borra datos ni toca otras apps, y puede ejecutarse varias veces sin efecto adicional. |
| B | Subir las 3 fotos de los personajes a Storage | Son personales, así que no van al repositorio público |

**Tiempo estimado:** 45–60 minutos.

---

## 1 · Publicar en GitHub (por la web)

La carpeta `Navidad/_para_github/` ya tiene la versión nueva.

1. Repositorio `navidad` → **Add file → Upload files**.
2. En Finder abre `Documents/Navidad/_para_github` y pulsa **Cmd + Shift + .** para ver los archivos ocultos. Deben aparecer `.gitignore` y `.nojekyll`: **siguen faltando en GitHub**, así que esta vez inclúyelos.
3. **Cmd + A**, arrastra todo al recuadro de GitHub y espera a que terminen de cargarse todos los archivos.
4. Comprueba que las rutas se ven como `js/views/clues.js` y `css/phase3.css`, sin `_para_github/` delante.
5. **Commit directly to the main branch**. Mensaje sugerido: `Fase 3`.

En esta fase **no se elimina ningún archivo**: se reemplazan y se añaden.

Archivos nuevos que deben verse en GitHub tras subir:

```
css/phase3.css
js/characters.js   js/tree.js
js/views/clues.js  js/views/encounter.js  js/views/memories.js
js/views/countdown.js  js/views/photo-picker.js
database/migrations/20261203120000_christmas_07_selection_reason_privacy.sql
database/admin/test_exchange_celebrate_today.sql
docs/GUIA_VALIDACION_FASE3.md
tests/e2e/phase3_flow_test.py  tests/local/fixture_phase3.sql
```

✅ **Verificación:** 1–2 minutos después abre https://martinvivanco.github.io/navidad/?edicion=prueba-2026 y entra.

- La barra inferior del iPhone muestra **Inicio · Cartas · Elección · Pistas · Encuentro**.
- El inicio tiene la sección **Nuestro árbol**.

> Si ves la versión anterior, recarga ignorando la caché. En la laptop: Cmd + Shift + R. En el iPhone: cierra la pestaña y ábrela de nuevo; si sigue igual, ve a Ajustes → Safari → Avanzado → Datos de sitios web y borra los de `github.io`.

---

## 2 · Supabase: migración 07 y verificación

1. **SQL Editor → New query**. Pega el contenido de `database/migrations/20261203120000_christmas_07_selection_reason_privacy.sql` y pulsa **Run**.
   ✅ «Success. No rows returned».
2. Nueva consulta con `database/admin/verify_install.sql` → **Run**.
   ✅ **Una tabla de 16 filas:** de la 1 a la 15 con `ok = true` (la nueva es la 15: «El motivo de reapertura… solo lo conoce su autor»). La 16 es informativa, sin `ok`: lista los participantes de cada edición.
3. *(Opcional, recomendado)* Nueva consulta con `database/tests/security_tests.sql` → **Run**.
   ✅ Una fila: `✅ TODAS LAS PRUEBAS PASARON | 82`. Todo se revierte al final.

> El orden importa: si ejecutas las pruebas antes de la migración 07, se detienen en «el motivo de una reapertura sigue siendo privado tras completar». Es justo lo que corrige el paso 1.

---

## 3 · Fotos de Polar, Sapi y Copito (Storage privado)

Las fotos están en tu Mac, en `Documents/Navidad/assets/private/characters/` (`polar.webp`, `sapi.webp` y `copito.webp`). Esa carpeta está en `.gitignore`: **nunca se sube a GitHub**.

1. Averigua los identificadores de las dos ediciones. En **SQL Editor**:
   ```sql
   select slug, id from public.christmas_exchanges
   where slug in ('weihnachten-2026', 'prueba-2026');
   ```
2. **Storage → christmas-private**. Para **cada** `id`, el de la edición real y el de la de prueba:
   1. Entra en la carpeta con ese `id`. Si no existe, créala con **Create folder** y pega el `id` exacto.
   2. Dentro, crea la carpeta `shared` y, dentro de esta, `characters`.
   3. Dentro de `characters`, **Upload files** → sube los tres archivos.

   La ruta final debe ser exactamente:
   ```
   <id>/shared/characters/polar.webp
   <id>/shared/characters/sapi.webp
   <id>/shared/characters/copito.webp
   ```
   Los nombres van en minúsculas y con extensión `.webp`.
3. Cierra sesión en la app y vuelve a entrar. Las fotos se piden una vez por sesión.

✅ **Verificación:** en el inicio, la nota del personaje muestra su foto redonda en lugar de la inicial.

> Solo los dos participantes de cada edición pueden ver estas fotos, mediante enlaces firmados que caducan. Si falta alguna, la app muestra la inicial y sigue funcionando.

---

## 4 · Punto de partida en la edición de prueba

Si terminaste la Fase 2 con **ambas elecciones confirmadas**, continúa desde ahí; no hace falta reiniciar.

Si quieres empezar de cero:

1. **SQL Editor** → `database/admin/test_exchange_reset.sql`.
2. Repite rápidamente la Fase 2:
   1. acuerdo
   2. tres deseos cada uno
   3. sellado de ambas cartas
   4. **solo A** confirma su elección; B elige más adelante, en el paso 7 de la tabla

En la tabla: **A = laptop** y **B = iPhone**, ambos en `…/navidad/?edicion=prueba-2026`.

---

## 5 · Validar con dos dispositivos

### Navegación, árbol y personajes
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 1 | B (iPhone) | Inicio | **Nuestro árbol**: luces encendidas, dos adornos con inicial (M y A) y un regalo por cada elección confirmada; huecos punteados para lo que falta |
| 2 | B | Toca un regalo, un adorno, las luces y la estrella | Bajo el árbol aparece un mensaje de Sapi, Copito o Polar, con su foto si ya la subiste. Ningún mensaje revela qué se eligió |
| 3 | B | **Qué hay en nuestro árbol** | Descripción en texto de cada elemento y su estado |
| 4 | B | Cuenta regresiva | Días, horas, minutos y segundos avanzando |
| 5 | B | Pestaña **Cartas** | Selector «Mi carta / La carta de A». La pestaña sigue marcada en ambas |

### Etapa VII · El detalle que no pediste
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 6 | A | **Elección** → baja hasta «El detalle que no pediste» → marca la casilla, escribe una nota → **Guardar en privado** | «Marcado como preparado el…». B no ve nada de esto en ningún lugar |

### Etapa VI · Pistas
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 7 | B | **Pistas** sin haber elegido aún (si B ya eligió, pasa al 8) | «Las pistas se habilitan después de confirmar tu elección secreta». Después, B confirma su elección en **Elección** |
| 8 | A | **Pistas → Una canción → Escribir esta pista**: título, artista y un enlace de Spotify o YouTube → **Guardar borrador** | Casilla «Borrador · solo tú la ves» |
| 9 | A | **Un fragmento visual**: elige una foto → **Guardar borrador** | Se ve la foto en la casilla |
| 10 | A | En la canción → **Revelar ahora** → confirma | Casilla «Revelada»; ya no tiene botones de editar ni borrar |
| 11 | B | Sin recargar, mira el inicio | **En segundos**: «Copito trae una pista nueva». En el árbol aparece una estrellita |
| 12 | B | **Descubrir la pista** | Tarjeta cerrada → **Descubrir la pista** → canción con enlace que abre en otra pestaña |
| 13 | A | **Un acertijo**: escríbelo → **Guardar borrador → Programar** → elige hoy, **dentro de 3 minutos** (hora de Lima) → **Programar** | Casilla «Programada» con la hora |
| 14 | B | Deja **Pistas** abierta y no toques nada durante 3–4 minutos | El acertijo aparece solo, como mucho un minuto después de la hora. B no supo antes que existía |
| 15 | A | Revela también el fragmento visual | B lo ve; la foto se carga desde Storage privado |

### Etapa VIII · Encuentro
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 16 | B | **Encuentro** | Fecha, cuenta regresiva, presupuesto, «Cómo va la preparación» y «La confirmación se habilitará el…» |
| 17 | B | **¿Qué deseo crees que recibirás?** → elige uno (o «Prefiero no adivinar») + nota → **Guardar mi predicción** | «Guardada el…». A no la ve |
| 18 | Tú | **SQL Editor** → `database/admin/test_exchange_celebrate_today.sql` | Fila con `confirmacion_habilitada = true`. Solo afecta a la edición de prueba |
| 19 | A y B | Recarga **Encuentro** | Los tres requisitos aparecen marcados y se muestra **Confirmar que celebramos** |
| 20 | A | **Confirmar que celebramos** → **Sí, lo celebramos** | «Confirmaste la celebración. Falta Alison (prueba)»; la estrella del árbol empieza a encenderse, pero aún no brilla del todo |
| 21 | A | **Retirar mi confirmación** y vuelve a confirmar | Se retira y se repone |
| 22 | B | Encuentro → confirma | El árbol se ilumina, «Nuestra pequeña Navidad» → **Ver nuestro recuerdo** |
| 23 | A | Sin recargar | Su pantalla se actualiza en segundos y se ilumina el árbol, una sola vez por dispositivo |

### Recuerdo final
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 24 | A y B | **Recuerdo** | «Nuestra pequeña Navidad — 2026», qué eligió cada uno, las predicciones, las cartas con el deseo elegido marcado y las pistas reveladas. Sin puntos ni ganadores |
| 25 | B | **Nuestras palabras** → escribe y añade una foto → **Guardar mi recuerdo** | El formulario se convierte en su tarjeta de recuerdo («Guardado el…») con el botón **Editar mis palabras** |
| 26 | A | Sin recargar | Ve las palabras y la foto de B |
| 27 | A | Baja hasta el final del recuerdo y sigue desplazando | La página termina tras la frase final; la barra de secciones sigue fija abajo, a lo ancho de la pantalla |
| 28 | A | Pistas y Elección | Solo lectura: ni editar pistas, ni reabrir la elección, ni cambiar el detalle |

Si todo coincide, la Fase 3 queda validada. Para repetir: paso 4 (reiniciar) y de nuevo la Fase 2.

---

## 6 · La edición real

`weihnachten-2026` no se toca en ninguna de estas pruebas. Cuando registres a Alison (Fase 1, paso 11) y entréis sin `?edicion=…`, la experiencia empieza desde el acuerdo, con todo lo validado.

---

## Comportamientos útiles

- **La hora válida es la del servidor.** Las cuentas regresivas y las pistas programadas no dependen del reloj del teléfono.
- **Las pistas programadas llegan sin aviso previo.** Programar no avisa a la otra persona; la app comprueba cada minuto, y al volver a la pestaña, si hay algo nuevo.
- **Lo que se recuerda por dispositivo:** las pistas ya descubiertas, las novedades vistas y la ceremonia final. En otro dispositivo pueden volver a mostrarse.
- **Privacidad tras la celebración:**
  - se revelan las elecciones y las predicciones
  - el detalle que no pediste, su nota y el motivo de una reapertura siguen siendo solo de su autor
  - las pistas que nunca se revelaron tampoco se muestran

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| No aparecen las cinco secciones | Recarga ignorando la caché; comprueba en GitHub `js/views/shell.js` y `css/phase3.css` |
| `verify_install.sql`: la fila 15 sale en `false` | Falta el paso 2.1 (migración 07) |
| Los personajes siguen con la inicial | Revisa la ruta exacta `<id>/shared/characters/polar.webp`, en minúsculas y del intercambio correcto; luego cierra sesión y vuelve a entrar |
| «La fecha de revelación ya pasó» al programar | Elige una hora al menos un minuto en el futuro (hora de Lima) |
| No aparece «Confirmar que celebramos» | Revisa la lista de requisitos de la tarjeta: acuerdo confirmado por ambos, las dos elecciones y que hoy sea el día (paso 18) |
| Cualquier otro error | Captura de pantalla y número de paso de la tabla |

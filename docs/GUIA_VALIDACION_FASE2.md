# Guía de publicación y validación · Fase 2

La Fase 2 añade las pantallas de las etapas I a V:

- acuerdo
- carta de deseos y sellado
- revelación en sobres
- elección secreta

**No cambia la base de datos:** no hay que ejecutar ningún script nuevo en Supabase. Las reglas que usan estas pantallas ya están instaladas y validadas desde la Fase 1.

**Tiempo estimado:** 30–40 minutos.

---

## 1 · Publicar en GitHub (por la web)

La carpeta `Navidad/_para_github/` ya tiene la versión nueva, lista para arrastrar.

1. Repositorio `navidad` en GitHub → **Add file → Upload files**.
2. En Finder abre `Documents/Navidad/_para_github` y pulsa **Cmd + Shift + .** para ver los archivos ocultos.
3. **Cmd + A** y arrastra la selección al recuadro de GitHub. Arrastra el contenido, no la carpeta.
4. Comprueba que las rutas aparecen como `js/views/my-letter.js`, nunca con `_para_github/` delante.
5. Confirma con **Commit directly to the main branch**.

Los archivos con la misma ruta se reemplazan y los nuevos se añaden. En esta fase **no se borra ningún archivo**, así que la subida web es suficiente. Esta vez también subirán `.gitignore` y `.nojekyll`, que faltaron en la primera subida.

✅ **Verificación:** 1–2 minutos después, abre https://martinvivanco.github.io/navidad/?edicion=prueba-2026. Tras iniciar sesión debe aparecer la navegación con **Inicio · Acuerdo · Mi carta · Su carta · Elección**. En el teléfono aparece como barra inferior.

> Si ves la versión anterior, recarga ignorando la caché (Cmd + Shift + R en la laptop; en Android, cierra y vuelve a abrir la pestaña).

---

## 2 · Reiniciar la edición de prueba

El laboratorio de la Fase 1 dejó la edición `prueba-2026` completada. Para recorrerla desde el principio:

1. **Storage → christmas-private** → borra la carpeta con el `exchange_id` de prueba. Es opcional, solo libera espacio.
2. **SQL Editor** → ejecuta `database/admin/test_exchange_reset.sql`.

✅ **Esperado:** `Edición de prueba reiniciada`. Al entrar con A o B en la edición de prueba, el panel muestra «Acordemos fecha y presupuesto».

---

## 3 · Validar con dos dispositivos

Usa **A en la laptop** y **B en tu teléfono Android**, los dos en `…/navidad/?edicion=prueba-2026`. Así validas también la sincronización en vivo, que solo puede probarse contra Supabase real.

### Etapa I · Acuerdo
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 1 | A | Inicio → **Proponer el acuerdo**; elige una fecha, la hora y un presupuesto; añade una descripción → **Enviar propuesta** | Tarjeta «Propuesta actual» con el monto en soles; A aparece como confirmado |
| 2 | B | Sin recargar, mira su panel | **En segundos** cambia a «Martin (prueba) propuso un acuerdo» (sincronización en vivo) |
| 3 | B | **Revisar la propuesta → Sugerir un cambio**; cambia la hora → **Enviar la nueva propuesta** | Aviso de que las confirmaciones anteriores dejan de valer |
| 4 | A | Acuerdo | La confirmación de A vuelve a «pendiente» |
| 5 | A | **Confirmar este acuerdo** | «Acuerdo confirmado por ambos» |

### Etapas II y III · Carta y sellado
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 6 | B (teléfono) | Mi carta → **Escribir el deseo I**, con **foto desde la galería o la cámara** | Al guardar aparece la foto; «1 de 3 deseos escritos» |
| 7 | B | Mientras escribes, mira la parte inferior | La barra de navegación se oculta y el teclado no tapa el botón **Guardar** |
| 8 | B | Escribe un deseo con un precio mayor que el presupuesto | Aviso «supera el presupuesto»; el sellado queda bloqueado con su motivo |
| 9 | B | Empieza a escribir un deseo, recarga la página sin guardar y vuelve a abrirlo | «Recuperamos lo que estabas escribiendo» |
| 10 | B | Usa **Subir** y **Bajar** | Cambia el orden (solo visual) |
| 11 | B | Completa los tres deseos → **Sellar mi carta** → revisa → sella | Ceremonia del sello de cera; «Copito está esperando que llegue la segunda» |
| 12 | A | Sin recargar | Su panel muestra que la carta de B está sellada |
| 13 | A | Su carta | Sobre sellado, **sin ningún dato** de los deseos de B |
| 14 | B | Mi carta → **Deshacer el sellado** → vuelve a sellar | La carta se reabre y se vuelve a sellar |

### Etapa IV · Revelación
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 15 | A | Escribe y sella su carta | Ceremonia: «seis deseos han sido escritos» → **Descubrir sus deseos** |
| 16 | A | Abre los sobres en cualquier orden | Cada sobre se abre con animación; se ven la foto de B y el enlace |
| 17 | A | Recarga | Los sobres abiertos siguen abiertos, sin repetir la animación |

### Etapa V · Elección secreta
| # | Quién | Acción | ✅ Resultado esperado |
|---|---|---|---|
| 18 | A | **Elegir uno de sus deseos** → marca una opción, cambia a otra → **Continuar → Confirmar mi elección** | Ceremonia «El secreto está a salvo»; solo A ve el deseo elegido |
| 19 | B | Elección (sin recargar) | «Alguien ha elegido uno de tus deseos», **sin decir cuál** |
| 20 | A | **¿Surgió un problema de disponibilidad? → Reabrir mi elección** | Vuelve a la lista de opciones |
| 21 | B | Inicio | El progreso de A dice «Elección en revisión», sin detalles |
| 22 | A y B | Ambos confirman su elección | Inicio: «Los dos secretos están guardados» |

Si todo coincide, la Fase 2 queda validada. Para volver a probar, repite el paso 2.

---

## Comportamientos útiles

- **Borradores locales:** lo que se escribe en un deseo se guarda también en el dispositivo hasta pulsar **Guardar**. Si se cae la conexión, no se pierde nada.
- **Novedades mientras escribes:** si la otra persona hace algo mientras escribes, no se borra tu formulario. Aparece «Copito trae novedades» y se actualiza al terminar.
- **Fotos:** se optimizan en el propio teléfono (máximo 1600 px, WebP) antes de subirse, y se guardan en Storage privado. Solo la otra persona puede verlas, y únicamente después de abrirse las cartas.
- **Sobres abiertos:** se recuerdan por dispositivo. En otro dispositivo se pueden volver a abrir (es solo la animación).

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| No aparece la navegación nueva | Recarga ignorando la caché; comprueba en GitHub que se subió `js/views/shell.js` |
| La otra persona no ve los cambios sin recargar | Supabase → Database → Publications → `supabase_realtime` debe incluir `christmas_exchange_pulse` (paso 2.3 de la Fase 1). La app se actualiza igualmente al volver a la pestaña |
| Error al subir una foto | Prueba otra foto; si persiste, envíame el mensaje exacto |
| Cualquier otro error | Captura de pantalla y el paso de la tabla donde ocurrió |

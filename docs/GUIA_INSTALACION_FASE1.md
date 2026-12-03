# Guía de instalación y validación · Fase 1

Instala la base de datos en el proyecto Supabase compartido y valida autenticación, RLS, Storage privado y reglas de negocio con **cuentas de prueba**, antes de registrar a Alison.

**Tiempo estimado:** 45–60 minutos.
**Decisiones aplicadas:** sin servidor de correo (las altas usan contraseña temporal) e imágenes de los personajes en Storage privado.

> Regla general: si un paso no da el resultado esperado, **detente** y envíame el mensaje exacto o una captura. Ningún paso de esta guía borra datos de otras aplicaciones.

---

## 0 · Antes de empezar

### Qué se crea en tu proyecto

| Recurso | Detalle | ¿Afecta a otras apps? |
|---|---|---|
| 12 tablas `public.christmas_*` | Con RLS, sin escritura directa | No |
| Esquema `christmas_private` | Funciones internas, no expuesto por la API | No |
| 21 funciones `public.christmas_*` | RPC de negocio, solo para `authenticated` | No |
| Bucket `christmas-private` | Privado, 5 MB, solo imágenes | No |
| 7 políticas en `storage.objects` | Solo actúan sobre el bucket `christmas-private` | No (probado con políticas ajenas simuladas) |
| 1 tabla en la publicación `supabase_realtime` | `christmas_exchange_pulse` (solo un contador) | No |
| 1 fila en Redirect URLs (paso 9) | Aditiva | No |

### Qué NO se toca

Site URL · registro público («Allow new users to sign up») · SMTP · plantillas de correo · rate limits · política de contraseñas · Exposed schemas · tablas, funciones o políticas existentes.

### Archivos que vas a usar (todos en tu carpeta `Navidad`)

```
database/migrations/20261202120000_christmas_00_preflight.sql   paso 1
database/dist/christmas_install.sql                             paso 2
database/admin/verify_install.sql                               pasos 2 y 10
database/tests/security_tests.sql                               paso 3
database/admin/test_exchange_create.sql                         paso 5
database/admin/set_temporary_password.sql                       pasos 7 y 11
tools/laboratorio.html                                          paso 8
database/admin/test_exchange_reset.sql                          paso 8 (repetir)
database/admin/register_participants.sql                        paso 11
database/admin/test_exchange_remove.sql                         paso 10
assets/private/characters/*.webp                                paso 12 (no se suben a GitHub)
```

**Cómo ejecutar un script:** Supabase → **SQL Editor** → **New query** → pega el contenido **completo** del archivo → **Run**. Usa una pestaña nueva para cada script.

---

## 1 · Comprobaciones previas (solo lectura)

### 1.1 Conflictos de nombres
Ejecuta `database/migrations/20261202120000_christmas_00_preflight.sql`.

✅ **Esperado:** `Success. No rows returned`. En los mensajes puede aparecer `PREFLIGHT OK` y una lista informativa de las políticas que otras apps tienen en Storage.
❌ **Si dice** `PREFLIGHT: ya existen…` → detente y envíame el mensaje.

### 1.2 Triggers sobre `auth.users`
Pega y ejecuta:

```sql
select tgname as trigger, tgfoid::regproc as funcion
from pg_trigger
where tgrelid = 'auth.users'::regclass and not tgisinternal;
```

📝 Anota el resultado. Si aparece algún trigger de otra app (por ejemplo, uno que crea perfiles), el paso 3 podría fallar al crear usuarios temporales. No es grave: en ese caso, sáltate el paso 3, porque el laboratorio del paso 8 cubre lo mismo.

### 1.3 Esquemas expuestos
**Project Settings → Data API** (en algunas versiones del panel, *API*) → **Exposed schemas**: comprueba que incluye `public` y que **no** incluye `christmas_private` (aún no existe). **No lo cambies.**

---

## 2 · Instalar la base de datos

### 2.1 Instalación atómica
Ejecuta `database/dist/christmas_install.sql` completo.

- Si el editor advierte sobre operaciones potencialmente destructivas, es por los `revoke` y `alter table` sobre los **objetos nuevos** del propio script. Puedes confirmar.
- Es una sola transacción: si algo falla, **no se aplica nada**.

✅ **Esperado:** `Success. No rows returned`.

### 2.2 Verificación automática
Ejecuta `database/admin/verify_install.sql`.

✅ **Esperado:** 15 filas, **todas con `ok = true`** (en instalaciones anteriores a la Fase 3, la fila 15 requiere la migración 07: ver la guía de la Fase 3). La fila 13 muestra el `exchange_id` de `weihnachten-2026`: **anótalo**, lo necesitarás en el paso 12. La segunda consulta (participantes) sale vacía.

### 2.3 Verificación visual (opcional)
- **Table Editor:** aparecen las tablas `christmas_*`, ninguna marcada como «RLS disabled».
- **Storage:** existe `christmas-private` con la etiqueta *Private*.
- **Database → Publications → supabase_realtime:** incluye `christmas_exchange_pulse`.

---

## 3 · Pruebas de seguridad en la base de datos (no dejan rastro)

Ejecuta `database/tests/security_tests.sql`.

Crea usuarios, una edición y datos temporales, ejecuta **82 comprobaciones** de privacidad y reglas, y termina en `ROLLBACK`.

✅ **Esperado:** una sola fila en *Results*:

| resultado | comprobaciones_superadas | nota |
|---|---|---|
| ✅ TODAS LAS PRUEBAS PASARON | 82 | Todo se revierte a continuación (ROLLBACK)… |

❌ **Si aparece** un error rojo `FALLO: …` → detente y envíamelo.
⚠️ **Si falla al insertar en `auth.users`** (por un trigger del paso 1.2) → no se aplicó nada; continúa en el paso 4.

**Comprueba que no quedó rastro** (opcional):
```sql
select (select count(*) from public.christmas_exchanges where slug = 'test-security-suite') as intercambios_de_prueba,
       (select count(*) from auth.users where email like '%.test@example.invalid') as usuarios_de_prueba;
```
✅ Ambos valores en `0`.

> El SQL Editor no muestra los mensajes `NOTICE`, solo el resultado de la última consulta que devuelve filas. Por eso el script termina con esa fila de resumen.

---

## 4 · Crear tres cuentas de prueba

**Authentication → Users → Add user → Create new user**, tres veces:

| Cuenta | Correo sugerido | Uso |
|---|---|---|
| A | `tucorreo+navidad-a@gmail.com` | Hará de Martin |
| B | `tucorreo+navidad-b@gmail.com` | Hará de Alison |
| X | `tucorreo+navidad-x@gmail.com` | Intruso: existe en Auth, pero no participa |

- Los alias `+algo` de Gmail llegan a tu buzón, por si algún correo llegara a enviarse.
- Marca **Auto Confirm User**.
- Usa contraseñas de al menos 12 caracteres y guárdalas en tu gestor de contraseñas.

✅ **Esperado:** las tres cuentas aparecen en la lista como confirmadas.

---

## 5 · Crear la edición de prueba

Abre `database/admin/test_exchange_create.sql`, sustituye en el editor los dos marcadores por los correos de **A** y **B** (el intruso X **no** se registra) y ejecuta.

✅ **Esperado:** dos filas con `prueba-2026`, los roles `martin`/`alison` y tus correos de prueba.
❌ **Si dice** `ya participa en la edición real` → estás usando una cuenta real; usa las de prueba.

---

## 6 · Servir la app en tu Mac (antes de publicar)

En Terminal:

```bash
cd ~/Documents/Navidad
python3 -m http.server 8080 --bind 127.0.0.1
```

`--bind 127.0.0.1` hace que solo tu Mac pueda acceder. Deja la terminal abierta mientras pruebas y ciérrala con `Ctrl+C` al terminar.

---

## 7 · Validar la autenticación en la app

Abre **http://localhost:8080/?edicion=prueba-2026**.

| # | Acción | ✅ Resultado esperado |
|---|---|---|
| 7.1 | Mira la esquina superior derecha | Distintivo «Edición de prueba · prueba-2026» |
| 7.2 | Entra con A y una contraseña incorrecta | «El correo o la contraseña no coinciden», sin entrar |
| 7.3 | Entra con A correctamente | «Willkommen, Martin · prueba» e introducción visible |
| 7.4 | Pulsa «Omitir introducción» y recarga | Sigues dentro y la introducción no reaparece |
| 7.5 | Abre http://localhost:8080/ (sin `?edicion`) | «Esta puerta pertenece a otra historia»: A no participa en la edición real |
| 7.6 | Vuelve a `?edicion=prueba-2026` y entra con X | «Esta puerta pertenece a otra historia» y sesión cerrada |
| 7.7 | Entra con A y pulsa «Cerrar sesión» | Vuelves a la entrada con «Has cerrado sesión» |

**Contraseña temporal (el flujo que usará Alison):**

| # | Acción | ✅ Resultado esperado |
|---|---|---|
| 7.8 | Ejecuta `set_temporary_password.sql` con el correo de **B** y una contraseña temporal | Mensaje `Contraseña temporal asignada… Cambio obligatorio marcado en 1 participación(es)` |
| 7.9 | Entra con B y la contraseña temporal | Pantalla «Elige tu contraseña definitiva» |
| 7.10 | Intenta ir a http://localhost:8080/?edicion=prueba-2026#/ | Vuelve a «Elige tu contraseña definitiva»: no se puede saltar |
| 7.11 | Elige una contraseña nueva | Panel «Willkommen, meine Liebe · prueba» |
| 7.12 | Cierra sesión y entra con la temporal | Rechazada |
| 7.13 | Entra con la nueva | Panel directamente, sin pedir cambio |

Actualiza en tu gestor la contraseña nueva de B.

---

## 8 · Laboratorio de validación (API real, ~1 minuto)

Abre **http://localhost:8080/tools/laboratorio.html**, completa los seis campos (A, B y X) y pulsa **Ejecutar validación**.

Recorre el intercambio completo con tres sesiones reales:

- acceso anónimo
- permisos de la API
- configuración bilateral
- Storage privado
- cartas, sellado y revelación
- Realtime
- elección secreta y reapertura
- pistas programadas con la hora del servidor
- predicciones, detalle privado, celebración y recuerdo

✅ **Esperado:** `Validación superada: 91 correctas · 0 fallidas · 0 avisos` (en el ensayo local con el emulador fueron 90 + 1 aviso, porque el emulador no implementa Realtime).
- Un aviso en **Realtime** no bloquea nada (ver resolución de problemas).
- La sección 9 (celebración) se omite con un aviso si lo ejecutas entre las 23:50 y las 00:00 de Lima.

❌ **Cualquier fallo** → envíame una captura de la lista.

**Comprobaciones complementarias:**
- **Storage → christmas-private** → aparece una carpeta con el `exchange_id` de prueba, con imágenes en `wishes/`, `clues/` y `memories/`.
- Prueba un enlace público de uno de esos archivos: `https://xfpydxgevlmiqpzljgiu.supabase.co/storage/v1/object/public/christmas-private/<ruta>` debe devolver un **error**, porque el bucket no es público.

**Para repetir el laboratorio:** ejecuta `database/admin/test_exchange_reset.sql`. Si no lo haces, el laboratorio se detiene con esa misma instrucción.

---

## 9 · Publicar en GitHub Pages

### 9.1 Subir el código
```bash
cd ~/Documents/Navidad
git init -b main
git add .
git status          # revisa que NO aparezca assets/private/
git commit -m "Fase 1: arquitectura, seguridad y autenticación"
git remote add origin https://github.com/martinvivanco/navidad.git
git push -u origin main
```

### 9.2 Activar Pages
GitHub → repositorio `navidad` → **Settings → Pages → Build and deployment** → *Source*: **Deploy from a branch** → *Branch*: `main` / `(root)` → **Save**. Espera 1–2 minutos.

### 9.3 Redirect URLs (aditivo)
Supabase → **Authentication → URL Configuration → Redirect URLs → Add URL**:
```
https://martinvivanco.github.io/navidad/**
```
Sin SMTP, solo sirve para los enlaces de recuperación de cuentas del equipo (como la tuya). **No cambies la Site URL.**

### 9.4 Verificar la publicación
| # | Acción | ✅ Esperado |
|---|---|---|
| 9.4.1 | Abre https://martinvivanco.github.io/navidad/ | Pantalla de entrada, sin errores en la consola (DevTools) |
| 9.4.2 | Laptop: `…/navidad/?edicion=prueba-2026` con A | Panel de A |
| 9.4.3 | Tu teléfono: la misma URL con B | Panel de B, a la vez que A en la laptop |
| 9.4.4 | Recarga ambos y cierra/abre el navegador | La sesión se conserva |
| 9.4.5 | Opcional: `…/navidad/tools/laboratorio.html` (tras `test_exchange_reset.sql`) | Mismo resultado que en el paso 8 |

---

## 10 · Edición de prueba: conservar ahora y limpiar al final

**Recomendación:** conserva la edición y las cuentas de prueba durante las Fases 2 y 3, porque servirán para probar cada pantalla nueva sin tocar la edición real. Límpialas solo antes del uso definitivo:

1. **Storage → christmas-private** → borra la carpeta con el `exchange_id` de prueba. El borrado por SQL no está permitido en Storage.
2. Ejecuta `database/admin/test_exchange_remove.sql`.
3. **Authentication → Users** → borra A, B y X.
4. Ejecuta `database/admin/verify_install.sql` → 14 × `ok = true`.

---

## 11 · Registro definitivo (cuando decidas)

1. **Martin:** si ya tienes una cuenta en este proyecto, reutilízala. Si no, créala como en el paso 4, con tu correo real.
2. **Alison:** **Add user → Create new user** con su correo, cualquier contraseña aleatoria y **Auto Confirm User** marcado.
3. Ejecuta `database/admin/register_participants.sql` con ambos correos reales.
   ✅ Dos filas: `martin · Willkommen, Martin` y `alison · Willkommen, meine Liebe`.
   ❌ `es una cuenta de PRUEBA` → corrige el correo.
4. Ejecuta `database/admin/set_temporary_password.sql` con el correo de Alison y la contraseña temporal que le darás. Esto marca el cambio obligatorio.
5. Entrégale la contraseña temporal en persona. En Chrome Android, en https://martinvivanco.github.io/navidad/, elegirá la suya y verá «Willkommen, meine Liebe».
6. Si algún día la olvida, repite el paso 4.

---

## 12 · Imágenes de Polar, Sapi y Copito (Storage privado)

Están optimizadas (WebP con transparencia, 45–93 KB) en `assets/private/characters/`. `.gitignore` las excluye de GitHub.

1. **Storage → christmas-private → Create folder**: el `exchange_id` de `weihnachten-2026` (paso 2.2).
2. Dentro, crea `shared`, y dentro de esta, `characters`.
3. Sube `polar.webp`, `sapi.webp` y `copito.webp` a `<exchange_id>/shared/characters/`.

✅ Solo las verán los participantes autenticados. Se mostrarán en la Fase 3.

---

## Resolución de problemas

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| `PREFLIGHT: ya existen…` | Objetos con el mismo nombre | Detente y envíame el mensaje |
| `FALLO: …` en el paso 3 | Una regla no se cumple | Envíame el mensaje exacto |
| Error al insertar en `auth.users` en el paso 3 | Trigger de otra app | Sáltate el paso 3; el paso 8 lo cubre |
| `Email not confirmed` al entrar | No se marcó *Auto Confirm User* | Authentication → Users → usuario → *Confirm email* |
| Laboratorio: `no son participantes de prueba-2026` | Falta el paso 5 o el correo no coincide | Repite el paso 5 |
| Laboratorio: aviso de Realtime | Realtime desactivado o tabla fuera de la publicación | Revisa el paso 2.3; la app funciona igual, actualizando el estado al volver a la pestaña |
| «¿Primera vez o no recuerdas tu contraseña?» no envía nada | Sin SMTP, Supabase solo envía a miembros del equipo | Esperado: usa `set_temporary_password.sql` |
| `Por seguridad, solicita un enlace…` al cambiar la contraseña | *Secure password change* del proyecto exige un inicio de sesión reciente | Cierra sesión, entra de nuevo y repite |
| La app abre otra aplicación tras un enlace | Falta la Redirect URL | Paso 9.3 |

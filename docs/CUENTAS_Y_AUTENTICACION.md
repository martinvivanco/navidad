# Cuentas y autenticación

> **Decisión vigente (3 dic 2026): sin servidor de correo.** Se usa la opción C de este documento con contraseña temporal y cambio obligatorio (`database/admin/set_temporary_password.sql`). El procedimiento paso a paso está en [`GUIA_INSTALACION_FASE1.md`](GUIA_INSTALACION_FASE1.md). Las opciones A y B siguen disponibles si en el futuro se configura un SMTP propio.

Guía para dar de alta a Martin y Alison **sin modificar ninguna configuración global** del proyecto Supabase compartido.

## Cómo funciona

| Pieza | Dónde vive | Qué decide |
|---|---|---|
| Identidad (correo + contraseña) | Supabase Auth (`auth.users`) | Quién eres |
| Autorización | Tabla `christmas_participants` (UUID de `auth.users`) | Si puedes entrar a esta experiencia y con qué rol |
| Reglas | Funciones PostgreSQL + RLS | Qué puedes ver y hacer en cada etapa |

Una cuenta válida del proyecto que **no** figure en `christmas_participants` puede iniciar sesión en Supabase, pero la app le muestra «Esta puerta pertenece a otra historia», cierra su sesión, y la base de datos no le devuelve ninguna fila (verificado en `database/tests/security_tests.sql`).

### Flujos que implementa la app

| Flujo | Ruta | Qué pasa |
|---|---|---|
| Inicio de sesión | `#/entrar` | Correo + contraseña → la base de datos confirma que eres participante → panel |
| Activación por invitación | correo → `#/clave` | El enlace de invitación abre la app con sesión; se exige crear contraseña antes de entrar al panel |
| Contraseña inicial / recuperación | `#/acceso` → correo → `#/clave` | «¿Primera vez o no recuerdas tu contraseña?» envía un enlace de un solo uso |
| Enlace caducado o ya usado | `#/acceso?motivo=caducado` | Mensaje claro y formulario para pedir otro |
| Cambio voluntario | `#/clave` desde el panel | «Cambiar contraseña» |
| Cerrar sesión | panel | Solo cierra este dispositivo (`scope: local`) |
| Sesión caducada | cualquiera | Vuelve a `#/entrar` con aviso, sin perder la ruta |

Detalles técnicos relevantes:

- **Flujo implícito**, no PKCE: los enlaces funcionan aunque Alison los abra en un dispositivo distinto del que los pidió (por ejemplo, desde la app de Gmail en Android).
- La app procesa el fragmento `#access_token=…` **antes** que el enrutador y lo borra de la barra de direcciones y del historial.
- La sesión se guarda con una clave propia (`el-arte-de-desear.auth.v1`). Así no se mezcla con otras apps de este proyecto publicadas también en `martinvivanco.github.io`, que comparten el mismo origen.
- El mensaje tras pedir un enlace es siempre el mismo, exista o no el correo, para no revelar quién participa.
- La interfaz exige 10 caracteres mínimos. La política de contraseñas del servidor es global y no se modifica.

## Paso 1 · Redirect URLs (único cambio en Auth, y es aditivo)

Supabase → **Authentication → URL Configuration → Redirect URLs** → *Add URL*:

```
https://martinvivanco.github.io/navidad/**
```

Opcional, para pruebas locales:

```
http://localhost:8080/navidad/**
```

Añadir URLs a la lista **no afecta** a otras aplicaciones.

> ⚠️ **No cambies la Site URL.** Pertenece a la configuración global y otras apps pueden depender de ella. Si el `redirect_to` de un enlace no está en la lista, Supabase envía a la persona a la Site URL, es decir, a otra aplicación. Por eso el Paso 1 es imprescindible.

### Qué NO hay que tocar (configuración global)

- Site URL
- «Allow new users to sign up»: si está activo, alguien podría crear una cuenta mediante la API, pero no obtendría ningún acceso porque no figuraría en `christmas_participants`.
- Plantillas de correo
- Política de contraseñas, rate limits y proveedores

## Paso 2 · Entrega de correos (decisión pendiente)

Sin un **SMTP propio**, Supabase solo envía correos de Auth a miembros del equipo de la organización y con un límite muy bajo por hora. Si tu proyecto usa el servicio por defecto, **la invitación y la recuperación no le llegarán a Alison**.

Compruébalo en **Authentication → Emails → SMTP Settings**:

- **Ya hay SMTP propio** (configurado para otra app): no hay que hacer nada.
- **No hay SMTP propio**: elige una opción:
  1. Configurar un SMTP propio (Brevo, Resend, Gmail con contraseña de aplicación…). Es un **cambio global**: también cambia el remitente de los correos de tus otras apps. Recomendado si quieres recuperación de contraseña real.
  2. Alta sin correo (opción C abajo). Sin SMTP, si Alison olvida su contraseña habrá que restablecerla a mano.
  3. **No** añadas a Alison como miembro de la organización de Supabase para recibir los correos: obtendría acceso al panel y a todos los datos.

## Paso 3 · Crear o reutilizar las cuentas

Elige una opción para cada persona.

### A · Invitación por correo (cuenta nueva, requiere entrega de correos)

El botón «Invite user» del panel envía a la persona a la **Site URL**, que puede ser otra app. Usa el script, que fija el `redirect_to` a esta app:

```bash
./scripts/invite-participant.sh
```

Pide el correo y la **clave secreta** (Settings → API Keys → `sb_secret_…` o la `service_role` heredada) de forma oculta. La clave no se guarda en disco, en el historial ni en el repositorio. Ejecútalo solo en tu computadora.

La persona recibe el correo → abre el enlace → la app le pide **crear su contraseña** → entra.

### B · Cuenta creada en el panel + enlace de acceso (requiere entrega de correos)

1. Authentication → Users → **Add user → Create new user**.
2. Correo de la persona, una contraseña aleatoria que **nadie** conserve y **Auto Confirm User** activado.
3. La persona abre la app → «¿Primera vez o no recuerdas tu contraseña?» → recibe el enlace → crea su contraseña.

Nadie más llega a conocer la contraseña definitiva.

### C · Sin correo (opción elegida)

1. Authentication → Users → **Add user → Create new user**, con **Auto Confirm User** activado.
2. Registra la cuenta (Paso 4) y ejecuta `database/admin/set_temporary_password.sql` con la contraseña temporal.
3. Entrégasela a la persona por un canal privado. En su primer acceso, la app **obliga** a elegir una contraseña nueva antes de mostrar el panel.
4. Si la olvida, repite el punto 2.

### D · Reutilizar una cuenta existente

Si la cuenta ya existe en el proyecto (por ejemplo, la de Martin para otra app), no hay que crear nada: pasa directamente al Paso 4. La contraseña es la misma que en las otras apps del proyecto, porque comparten `auth.users`.

## Paso 4 · Registrar a los participantes

1. Abre `database/admin/register_participants.sql` en **SQL Editor**.
2. Sustituye `<CORREO_DE_MARTIN>` y `<CORREO_DE_ALISON>` **solo en el editor**, sin guardarlo en el repositorio.
3. Ejecuta. El script busca el UUID de cada cuenta y lo registra con su rol y su saludo:
   - Martin → «Willkommen, Martin»
   - Alison → «Willkommen, meine Liebe»
4. La consulta final debe mostrar **dos filas**.

Es idempotente y aborta si un rol ya está ocupado por otra cuenta. Los saludos viven en la base de datos, no en el código público.

## Paso 5 · Verificación

1. Inicia sesión como Martin en la laptop → panel con «Willkommen, Martin».
2. Inicia sesión como Alison en Chrome Android → «Willkommen, meine Liebe».
3. Con una cuenta de otra app del proyecto → «Esta puerta pertenece a otra historia».
4. Pide un enlace desde «¿Primera vez…?» y ábrelo en otro dispositivo → pantalla «Elige una nueva contraseña».
5. Abre ese mismo enlace por segunda vez → «El enlace caducó o ya fue utilizado».

## Riesgos residuales conocidos

- **Mismo origen en GitHub Pages:** cualquier otra página publicada en `martinvivanco.github.io/*` podría leer el `localStorage` de esta app, incluida la sesión. La clave propia evita choques accidentales, pero no aísla frente a código malicioso tuyo en otra ruta. Mitigación: no publicar código de terceros en tu sitio de usuario o, si quieres aislamiento total, usar un dominio propio.
- **Escáneres de correo:** algunos filtros corporativos abren los enlaces antes que la persona y los consumen. Si ocurre, basta con pedir otro desde `#/acceso`.

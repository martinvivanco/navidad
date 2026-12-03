-- El arte de desear · instalación completa (generado por database/build_install.sh)
-- Ejecutar UNA vez en Supabase → SQL Editor. Es atómico: si algo falla, no se aplica nada.
begin;

-- >>> 20261202120000_christmas_00_preflight.sql
-- =====================================================================
-- 00 · PREFLIGHT (solo lectura)
-- El arte de desear · Weihnachten 2026
-- ---------------------------------------------------------------------
-- Comprueba que el proyecto Supabase compartido no tenga ya objetos con
-- los nombres que crearán las migraciones siguientes. No modifica nada.
-- Si encuentra un conflicto, aborta con un mensaje claro y la transacción
-- de instalación completa se revierte.
-- =====================================================================

do $$
declare
  v_conflicts text;
begin
  -- Tablas, vistas, secuencias o tipos con prefijo christmas_ en public.
  select string_agg(format('public.%I (relkind=%s)', c.relname, c.relkind), ', ')
    into v_conflicts
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    and c.relname like 'christmas\_%';
  if v_conflicts is not null then
    raise exception 'PREFLIGHT: ya existen relaciones christmas_* en public: %', v_conflicts;
  end if;

  -- Funciones con prefijo christmas_ en public.
  select string_agg(format('public.%I', p.proname), ', ')
    into v_conflicts
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname like 'christmas\_%';
  if v_conflicts is not null then
    raise exception 'PREFLIGHT: ya existen funciones christmas_* en public: %', v_conflicts;
  end if;

  -- Esquema privado de ayudantes.
  if exists (select 1 from pg_namespace where nspname = 'christmas_private') then
    raise exception 'PREFLIGHT: el esquema christmas_private ya existe.';
  end if;

  -- Bucket de Storage.
  if to_regclass('storage.buckets') is null then
    raise exception 'PREFLIGHT: no se encontró storage.buckets. ¿Es un proyecto Supabase?';
  end if;
  if exists (select 1 from storage.buckets where id = 'christmas-private') then
    raise exception 'PREFLIGHT: el bucket christmas-private ya existe.';
  end if;

  -- Políticas de Storage con nuestro prefijo.
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname like 'christmas%'
  ) then
    raise exception 'PREFLIGHT: ya existen políticas christmas* en storage.objects.';
  end if;

  -- Dependencias de Supabase.
  if to_regprocedure('auth.uid()') is null then
    raise exception 'PREFLIGHT: no existe auth.uid().';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated')
     or not exists (select 1 from pg_roles where rolname = 'anon') then
    raise exception 'PREFLIGHT: faltan los roles anon/authenticated.';
  end if;

  raise notice 'PREFLIGHT OK: no hay conflictos de nombres.';
end $$;

-- Informativo: políticas permisivas de OTRAS aplicaciones sobre
-- storage.objects. No se modifican. La migración 05 añade políticas
-- RESTRICTIVAS que garantizan la privacidad del bucket christmas-private
-- aunque alguna de estas políticas sea muy amplia.
do $$
declare r record;
begin
  for r in
    select policyname, cmd, roles::text as roles
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and permissive = 'PERMISSIVE'
  loop
    raise notice 'Política existente en storage.objects (se conserva): % [% · %]', r.policyname, r.cmd, r.roles;
  end loop;
end $$;

-- >>> 20261202120100_christmas_01_schema.sql
-- =====================================================================
-- 01 · ESQUEMA
-- El arte de desear · Weihnachten 2026
-- ---------------------------------------------------------------------
-- Principios:
--   * Todo objeto nuevo usa el prefijo christmas_ (public) o vive en el
--     esquema christmas_private (no expuesto por la API de datos).
--   * Ninguna tabla acepta escrituras directas desde el cliente: todas las
--     mutaciones pasan por funciones RPC transaccionales (migración 03).
--   * Las lecturas directas se controlan con RLS (migración 04).
--   * La identidad nunca viaja desde el cliente: se obtiene de auth.uid().
-- =====================================================================

create schema christmas_private;
comment on schema christmas_private is
  'El arte de desear: funciones auxiliares internas. NO añadir a "Exposed schemas" de la API.';
revoke all on schema christmas_private from public;

-- ---------------------------------------------------------------------
-- Intercambio (una fila por edición; extensible a futuras navidades)
-- ---------------------------------------------------------------------
create table public.christmas_exchanges (
  id                   uuid primary key default gen_random_uuid(),
  slug                 text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  title                text not null check (char_length(title) between 1 and 120),
  edition_label        text not null check (char_length(edition_label) between 1 and 60),
  timezone             text not null default 'America/Lima' check (timezone in ('America/Lima')),
  currency             char(3) not null default 'PEN' check (currency = 'PEN'),

  -- Configuración vigente o propuesta. Cada propuesta incrementa la versión
  -- e invalida las confirmaciones anteriores.
  config_version       integer not null default 0 check (config_version >= 0),
  celebration_at       timestamptz,
  budget_max           numeric(10,2) check (budget_max is null or (budget_max > 0 and budget_max <= 100000)),
  wishes_deadline      date,
  gifts_deadline       date,
  description          text check (description is null or char_length(description) <= 1000),
  proposed_by          uuid,
  proposed_at          timestamptz,
  config_confirmed_at  timestamptz,

  -- Hitos irreversibles.
  letters_revealed_at  timestamptz,
  completed_at         timestamptz,

  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),

  constraint christmas_exchanges_completed_after_reveal
    check (completed_at is null or letters_revealed_at is not null)
);
comment on table public.christmas_exchanges is 'El arte de desear: una edición del intercambio.';

-- ---------------------------------------------------------------------
-- Participantes: la autorización se basa en el UUID de auth.users.
-- Exactamente dos roles posibles por intercambio (martin, alison).
-- Las filas se insertan manualmente desde el SQL Editor (ver
-- database/admin/register_participants.sql); el cliente no puede escribir.
-- ---------------------------------------------------------------------
create table public.christmas_participants (
  id            uuid primary key default gen_random_uuid(),
  exchange_id   uuid not null references public.christmas_exchanges(id) on delete restrict,
  user_id       uuid not null references auth.users(id) on delete restrict,
  role_key      text not null check (role_key in ('martin', 'alison')),
  display_name  text not null check (char_length(display_name) between 1 and 40),
  greeting      text not null check (char_length(greeting) between 1 and 80),
  intro_seen_at timestamptz,
  -- Sin correo de recuperación, el administrador puede asignar una
  -- contraseña temporal; la app obliga a cambiarla en el siguiente acceso.
  password_change_required boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (exchange_id, role_key),
  unique (exchange_id, user_id),
  unique (id, exchange_id)                 -- destino de FKs compuestas
);
comment on table public.christmas_participants is
  'El arte de desear: participantes autorizados (máximo dos por intercambio).';

alter table public.christmas_exchanges
  add constraint christmas_exchanges_proposed_by_fkey
  foreign key (proposed_by) references public.christmas_participants(id) on delete restrict;

-- ---------------------------------------------------------------------
-- Confirmaciones de configuración (una por participante; válida solo si
-- config_version coincide con la versión vigente del intercambio).
-- ---------------------------------------------------------------------
create table public.christmas_configuration_confirmations (
  exchange_id     uuid not null,
  participant_id  uuid not null,
  config_version  integer not null check (config_version > 0),
  confirmed_at    timestamptz not null default now(),
  primary key (participant_id),
  foreign key (participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict
);

-- ---------------------------------------------------------------------
-- Cartas: estado de sellado por participante.
-- (Ajuste sobre la propuesta original: separar el sellado de la identidad
-- del participante mantiene christmas_participants como tabla de
-- autorización pura, sin estados de negocio.)
-- ---------------------------------------------------------------------
create table public.christmas_letters (
  participant_id  uuid primary key,
  exchange_id     uuid not null,
  sealed_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict
);

-- ---------------------------------------------------------------------
-- Deseos: máximo tres por participante (position 1..3 + UNIQUE).
-- position es solo orden visual, no prioridad.
-- Los borradores pueden estar incompletos; la completitud se valida al sellar.
-- ---------------------------------------------------------------------
create table public.christmas_wishes (
  id                    uuid primary key default gen_random_uuid(),
  exchange_id           uuid not null,
  owner_participant_id  uuid not null,
  position              smallint not null check (position between 1 and 3),
  title                 text check (title is null or char_length(title) between 1 and 120),
  reason                text check (reason is null or char_length(reason) between 1 and 1000),
  reference_url         text check (
                          reference_url is null
                          or (char_length(reference_url) <= 2048 and reference_url ~ '^https://[^[:space:]<>"]+$')
                        ),
  approx_price          numeric(10,2) check (approx_price is null or (approx_price >= 0 and approx_price <= 100000)),
  color                 text check (color is null or char_length(color) <= 60),
  size_label            text check (size_label is null or char_length(size_label) <= 60),
  model                 text check (model is null or char_length(model) <= 120),
  notes                 text check (notes is null or char_length(notes) <= 1000),
  image_path            text check (image_path is null or char_length(image_path) <= 300),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint christmas_wishes_owner_position_key
    unique (owner_participant_id, position) deferrable initially immediate,
  unique (id, exchange_id),
  foreign key (owner_participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict
);
create index christmas_wishes_exchange_idx on public.christmas_wishes (exchange_id);

-- ---------------------------------------------------------------------
-- Elección secreta: una por participante. Solo su autor puede leerla
-- hasta que el intercambio se complete.
-- ---------------------------------------------------------------------
create table public.christmas_selections (
  chooser_participant_id  uuid primary key,
  exchange_id             uuid not null,
  wish_id                 uuid not null,
  status                  text not null check (status in ('confirmed', 'reopened')),
  confirmed_at            timestamptz,
  reopened_at             timestamptz,
  reopen_count            integer not null default 0 check (reopen_count >= 0),
  reopen_reason           text check (reopen_reason is null or char_length(reopen_reason) <= 300),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  foreign key (chooser_participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict,
  foreign key (wish_id, exchange_id)
    references public.christmas_wishes(id, exchange_id) on delete restrict,
  check (status <> 'confirmed' or confirmed_at is not null)
);
create index christmas_selections_wish_idx on public.christmas_selections (wish_id);

-- ---------------------------------------------------------------------
-- Pistas: máximo una por tipo y autor (=> máximo tres).
-- release_at NULL = borrador; futuro = programada; pasado = visible.
-- ---------------------------------------------------------------------
create table public.christmas_clues (
  id                    uuid primary key default gen_random_uuid(),
  exchange_id           uuid not null,
  author_participant_id uuid not null,
  kind                  text not null check (kind in ('song', 'image', 'riddle')),
  song_title            text check (song_title is null or char_length(song_title) between 1 and 120),
  song_artist           text check (song_artist is null or char_length(song_artist) between 1 and 120),
  link_url              text check (
                          link_url is null
                          or (char_length(link_url) <= 2048 and link_url ~ '^https://[^[:space:]<>"]+$')
                        ),
  comment               text check (comment is null or char_length(comment) <= 280),
  image_path            text check (image_path is null or char_length(image_path) <= 300),
  riddle_text           text check (riddle_text is null or char_length(riddle_text) between 1 and 500),
  release_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (author_participant_id, kind),
  foreign key (author_participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict
);
create index christmas_clues_exchange_release_idx on public.christmas_clues (exchange_id, release_at);

-- ---------------------------------------------------------------------
-- Predicción: qué deseo propio cree cada uno que recibirá. Privada hasta
-- completar el intercambio.
-- ---------------------------------------------------------------------
create table public.christmas_predictions (
  participant_id     uuid primary key,
  exchange_id        uuid not null,
  predicted_wish_id  uuid,
  note               text check (note is null or char_length(note) <= 500),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict,
  foreign key (predicted_wish_id, exchange_id)
    references public.christmas_wishes(id, exchange_id) on delete restrict
);

-- ---------------------------------------------------------------------
-- "El detalle que no pediste": marca privada, nunca visible para la pareja.
-- ---------------------------------------------------------------------
create table public.christmas_secret_details (
  participant_id  uuid primary key,
  exchange_id     uuid not null,
  prepared_at     timestamptz,
  private_note    text check (private_note is null or char_length(private_note) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict
);

-- ---------------------------------------------------------------------
-- Confirmación bilateral de la celebración.
-- ---------------------------------------------------------------------
create table public.christmas_completion_confirmations (
  participant_id  uuid primary key,
  exchange_id     uuid not null,
  confirmed_at    timestamptz not null default now(),
  foreign key (participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict
);

-- ---------------------------------------------------------------------
-- Recuerdo final: reflexión y fotografía de cada participante.
-- ---------------------------------------------------------------------
create table public.christmas_memories (
  participant_id  uuid primary key,
  exchange_id     uuid not null,
  reflection      text check (reflection is null or char_length(reflection) <= 2000),
  photo_path      text check (photo_path is null or char_length(photo_path) <= 300),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (participant_id, exchange_id)
    references public.christmas_participants(id, exchange_id) on delete restrict
);

-- ---------------------------------------------------------------------
-- Pulso compartido para Realtime: solo un contador de revisión, sin
-- ningún dato privado. Los clientes se suscriben y vuelven a pedir su
-- estado mediante christmas_get_state().
-- ---------------------------------------------------------------------
create table public.christmas_exchange_pulse (
  exchange_id  uuid primary key references public.christmas_exchanges(id) on delete restrict,
  revision     bigint not null default 0,
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- updated_at automático
-- ---------------------------------------------------------------------
create function christmas_private.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'christmas_exchanges', 'christmas_participants', 'christmas_letters', 'christmas_wishes',
    'christmas_selections', 'christmas_clues', 'christmas_predictions',
    'christmas_secret_details', 'christmas_memories'
  ] loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function christmas_private.set_updated_at()',
      t || '_set_updated_at', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- RLS y privilegios: se revoca TODO lo que Supabase concede por defecto
-- y se concede solo SELECT (filtrado por RLS) a authenticated.
-- Ninguna tabla concede INSERT/UPDATE/DELETE a roles de la API.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'christmas_exchanges', 'christmas_participants', 'christmas_configuration_confirmations',
    'christmas_letters', 'christmas_wishes', 'christmas_selections', 'christmas_clues',
    'christmas_predictions', 'christmas_secret_details', 'christmas_completion_confirmations',
    'christmas_memories', 'christmas_exchange_pulse'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end $$;

grant select on
  public.christmas_exchanges,
  public.christmas_configuration_confirmations,
  public.christmas_letters,
  public.christmas_wishes,
  public.christmas_selections,
  public.christmas_clues,
  public.christmas_predictions,
  public.christmas_secret_details,
  public.christmas_completion_confirmations,
  public.christmas_memories,
  public.christmas_exchange_pulse
to authenticated;

-- En participantes se omite user_id: la pareja no necesita conocer el UUID
-- de autenticación del otro.
grant select (id, exchange_id, role_key, display_name, greeting, intro_seen_at, password_change_required, created_at, updated_at)
  on public.christmas_participants to authenticated;

-- >>> 20261202120200_christmas_02_private_helpers.sql
-- =====================================================================
-- 02 · FUNCIONES AUXILIARES PRIVADAS (esquema christmas_private)
-- ---------------------------------------------------------------------
-- Este esquema NO está expuesto por la API REST de Supabase. Aun así,
-- authenticated (y anon, en el caso de Storage) necesita EXECUTE sobre
-- las funciones usadas dentro de políticas RLS, porque la expresión de la
-- política se evalúa con los privilegios de quien consulta.
--
-- Todas son SECURITY DEFINER con search_path vacío y referencias
-- totalmente calificadas, para que no puedan ser secuestradas por
-- objetos con el mismo nombre en otros esquemas.
-- =====================================================================

-- Lanza un error de negocio con un código estable que el cliente traduce.
create function christmas_private.fail(p_code text, p_errcode text default 'P0001')
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using message = 'christmas:' || p_code, errcode = p_errcode;
end $$;

-- Texto limpio: recorta espacios y convierte cadena vacía en NULL.
create function christmas_private.clean_text(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(p_value), '')
$$;

-- Valida un enlace externo: solo https, sin espacios ni caracteres de
-- inyección HTML, longitud máxima 2048. Devuelve el valor limpio o NULL.
create function christmas_private.clean_url(p_value text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare v text := christmas_private.clean_text(p_value);
begin
  if v is null then return null; end if;
  if char_length(v) > 2048 or v !~ '^https://[^[:space:]<>"]+$' then
    perform christmas_private.fail('invalid_url');
  end if;
  return v;
end $$;

-- Precio orientativo: acepta texto o número con hasta dos decimales.
create function christmas_private.clean_price(p_value text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare v text := replace(christmas_private.clean_text(p_value), ',', '.');
begin
  if v is null then return null; end if;
  if v !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then
    perform christmas_private.fail('invalid_price');
  end if;
  return v::numeric(10,2);
end $$;

-- ---------------------------------------------------------------------
-- Identidad
-- ---------------------------------------------------------------------
create function christmas_private.current_participant_id(p_exchange_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.christmas_participants p
  where p.exchange_id = p_exchange_id
    and p.user_id = (select auth.uid())
$$;

create function christmas_private.is_participant(p_exchange_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select christmas_private.current_participant_id(p_exchange_id) is not null
$$;

create function christmas_private.letters_revealed(p_exchange_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.christmas_exchanges e
    where e.id = p_exchange_id and e.letters_revealed_at is not null
  )
$$;

create function christmas_private.is_completed(p_exchange_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.christmas_exchanges e
    where e.id = p_exchange_id and e.completed_at is not null
  )
$$;

-- Exige que el usuario autenticado participe en el intercambio.
create function christmas_private.require_participant(p_exchange_id uuid)
returns public.christmas_participants
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v public.christmas_participants;
begin
  if (select auth.uid()) is null then
    perform christmas_private.fail('not_authenticated', '42501');
  end if;
  select p.* into v
  from public.christmas_participants p
  where p.exchange_id = p_exchange_id and p.user_id = (select auth.uid());
  if not found then
    perform christmas_private.fail('not_participant', '42501');
  end if;
  return v;
end $$;

-- Bloquea la fila del intercambio. TODAS las transiciones de estado
-- comienzan aquí, de modo que dos acciones simultáneas de Martin y Alison
-- se serializan y la segunda ve el resultado confirmado de la primera.
create function christmas_private.lock_exchange(p_exchange_id uuid)
returns public.christmas_exchanges
language plpgsql
security definer
set search_path = ''
as $$
declare v public.christmas_exchanges;
begin
  select e.* into v from public.christmas_exchanges e where e.id = p_exchange_id for update;
  if not found then
    perform christmas_private.fail('exchange_not_found');
  end if;
  return v;
end $$;

create function christmas_private.assert_open(p_exchange public.christmas_exchanges)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_exchange.completed_at is not null then
    perform christmas_private.fail('exchange_completed');
  end if;
end $$;

create function christmas_private.partner_of(p_me public.christmas_participants)
returns public.christmas_participants
language sql
stable
security definer
set search_path = ''
as $$
  select p.* from public.christmas_participants p
  where p.exchange_id = p_me.exchange_id and p.id <> p_me.id
$$;

-- Incrementa el pulso compartido (Realtime). No contiene datos privados.
create function christmas_private.touch(p_exchange_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.christmas_exchange_pulse as x (exchange_id, revision, updated_at)
  values (p_exchange_id, 1, now())
  on conflict (exchange_id) do update
    set revision = x.revision + 1, updated_at = now()
$$;

-- ¿Ha comenzado el día de la celebración en la zona horaria del intercambio?
create function christmas_private.celebration_open(p_exchange public.christmas_exchanges)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_exchange.celebration_at is not null
     and now() >= (((p_exchange.celebration_at at time zone p_exchange.timezone)::date)::timestamp
                   at time zone p_exchange.timezone)
$$;

-- Hoy, en la zona horaria del intercambio.
create function christmas_private.local_today(p_exchange public.christmas_exchanges)
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone p_exchange.timezone)::date
$$;

-- ---------------------------------------------------------------------
-- Rutas de Storage
-- Formato: {exchange_id}/{participant_id}/{wishes|clues|memories}/{archivo}
--          {exchange_id}/shared/characters/{archivo}
-- ---------------------------------------------------------------------
create function christmas_private.is_uuid(p_value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

-- Valida que una ruta enviada en una RPC pertenezca al participante y al
-- tipo de contenido indicados. Devuelve la ruta limpia o NULL.
create function christmas_private.clean_own_path(
  p_value text, p_me public.christmas_participants, p_kind text
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare v text := christmas_private.clean_text(p_value);
begin
  if v is null then return null; end if;
  if v !~ ('^' || p_me.exchange_id::text || '/' || p_me.id::text || '/' || p_kind
           || '/[a-z0-9-]{8,64}\.(webp|jpg|jpeg|png)$') then
    perform christmas_private.fail('invalid_image_path');
  end if;
  return v;
end $$;

create function christmas_private.storage_can_read(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(p_name, '/');
  v_exchange uuid;
  v_me uuid;
  v_owner uuid;
begin
  if (select auth.uid()) is null or coalesce(array_length(v_parts, 1), 0) <> 4
     or not christmas_private.is_uuid(v_parts[1]) then
    return false;
  end if;
  v_exchange := v_parts[1]::uuid;
  v_me := christmas_private.current_participant_id(v_exchange);
  if v_me is null then return false; end if;

  if v_parts[2] = 'shared' then
    return v_parts[3] = 'characters';
  end if;
  if not christmas_private.is_uuid(v_parts[2]) then return false; end if;
  v_owner := v_parts[2]::uuid;
  if v_owner = v_me then return true; end if;

  -- Contenido de la pareja: solo si un registro visible lo referencia.
  if v_parts[3] = 'wishes' then
    return christmas_private.letters_revealed(v_exchange) and exists (
      select 1 from public.christmas_wishes w
      where w.image_path = p_name and w.owner_participant_id = v_owner);
  elsif v_parts[3] = 'clues' then
    return exists (
      select 1 from public.christmas_clues c
      where c.image_path = p_name and c.author_participant_id = v_owner
        and c.release_at is not null and c.release_at <= now());
  elsif v_parts[3] = 'memories' then
    return christmas_private.is_completed(v_exchange) and exists (
      select 1 from public.christmas_memories m
      where m.photo_path = p_name and m.participant_id = v_owner);
  end if;
  return false;
end $$;

create function christmas_private.storage_can_insert(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(p_name, '/');
  v_exchange uuid;
  v_me uuid;
begin
  if (select auth.uid()) is null or coalesce(array_length(v_parts, 1), 0) <> 4
     or not christmas_private.is_uuid(v_parts[1]) or not christmas_private.is_uuid(v_parts[2])
     or v_parts[4] !~ '^[a-z0-9-]{8,64}\.(webp|jpg|jpeg|png)$' then
    return false;
  end if;
  v_exchange := v_parts[1]::uuid;
  v_me := christmas_private.current_participant_id(v_exchange);
  if v_me is null or v_parts[2]::uuid <> v_me then return false; end if;

  if v_parts[3] = 'wishes' then
    return not christmas_private.is_completed(v_exchange) and not exists (
      select 1 from public.christmas_letters l
      where l.participant_id = v_me and l.sealed_at is not null);
  elsif v_parts[3] = 'clues' then
    return not christmas_private.is_completed(v_exchange) and exists (
      select 1 from public.christmas_selections s where s.chooser_participant_id = v_me);
  elsif v_parts[3] = 'memories' then
    return christmas_private.is_completed(v_exchange);
  end if;
  return false;
end $$;

create function christmas_private.storage_can_delete(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(p_name, '/');
  v_exchange uuid;
  v_me uuid;
begin
  if (select auth.uid()) is null or coalesce(array_length(v_parts, 1), 0) <> 4
     or not christmas_private.is_uuid(v_parts[1]) or not christmas_private.is_uuid(v_parts[2]) then
    return false;
  end if;
  v_exchange := v_parts[1]::uuid;
  v_me := christmas_private.current_participant_id(v_exchange);
  if v_me is null or v_parts[2]::uuid <> v_me then return false; end if;

  if v_parts[3] = 'wishes' then
    -- Una imagen de una carta sellada forma parte de la carta: no se borra.
    return not exists (
      select 1 from public.christmas_wishes w
      join public.christmas_letters l on l.participant_id = w.owner_participant_id
      where w.image_path = p_name and l.sealed_at is not null);
  elsif v_parts[3] = 'clues' then
    return not exists (
      select 1 from public.christmas_clues c
      where c.image_path = p_name and c.release_at is not null and c.release_at <= now());
  elsif v_parts[3] = 'memories' then
    return true;
  end if;
  return false;
end $$;

-- ---------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------
revoke all on all functions in schema christmas_private from public;
grant usage on schema christmas_private to anon, authenticated;

grant execute on function
  christmas_private.current_participant_id(uuid),
  christmas_private.is_participant(uuid),
  christmas_private.letters_revealed(uuid),
  christmas_private.is_completed(uuid)
to authenticated;

-- Las políticas restrictivas de Storage se evalúan para cualquier rol
-- (también anon) en consultas sobre storage.objects; por eso anon necesita
-- EXECUTE. Las funciones devuelven false si no hay sesión.
grant execute on function
  christmas_private.is_uuid(text),
  christmas_private.storage_can_read(text),
  christmas_private.storage_can_insert(text),
  christmas_private.storage_can_delete(text)
to anon, authenticated;

-- >>> 20261202120300_christmas_03_rpc.sql
-- =====================================================================
-- 03 · FUNCIONES RPC (reglas de negocio)
-- ---------------------------------------------------------------------
-- Única vía de escritura para el cliente. Cada función:
--   1. Obtiene la identidad con auth.uid() (nunca acepta user_id).
--   2. Verifica la pertenencia al intercambio.
--   3. Bloquea la fila del intercambio (serializa acciones simultáneas).
--   4. Valida la etapa y los datos.
--   5. Escribe y, si el cambio es compartible, incrementa el pulso.
-- Los errores usan el formato 'christmas:<código>' (ver js/errors.js).
-- =====================================================================

-- ---------------------------------------------------------------------
-- ESTADO COMPARTIDO
-- Devuelve solo información que puede compartirse. Para el participante
-- conectado incluye además su propio progreso privado.
-- Nunca incluye identificadores de deseos elegidos.
-- ---------------------------------------------------------------------
create function public.christmas_get_state(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ex       public.christmas_exchanges;
  v_me       public.christmas_participants;
  v_partner  public.christmas_participants;
  v_p        public.christmas_participants;
  v_progress jsonb := '{}'::jsonb;
  v_is_me    boolean;
  v_sealed_count int;
  v_selected_count int;
  v_stage    text;
begin
  if (select auth.uid()) is null then
    return jsonb_build_object('authorized', false, 'reason', 'not_authenticated');
  end if;

  select e.* into v_ex from public.christmas_exchanges e where e.slug = p_slug;
  if not found then
    return jsonb_build_object('authorized', false, 'reason', 'not_participant');
  end if;

  select p.* into v_me from public.christmas_participants p
  where p.exchange_id = v_ex.id and p.user_id = (select auth.uid());
  if not found then
    -- Misma respuesta que un intercambio inexistente: no confirma nada.
    return jsonb_build_object('authorized', false, 'reason', 'not_participant');
  end if;

  v_partner := christmas_private.partner_of(v_me);

  for v_p in
    select p.* from public.christmas_participants p where p.exchange_id = v_ex.id order by p.role_key
  loop
    v_is_me := v_p.id = v_me.id;
    v_progress := v_progress || jsonb_build_object(v_p.role_key, jsonb_build_object(
      'participant_id', v_p.id,
      'display_name', v_p.display_name,
      'is_me', v_is_me,
      'config_confirmed', exists (
        select 1 from public.christmas_configuration_confirmations c
        where c.participant_id = v_p.id and c.config_version = v_ex.config_version and v_ex.config_version > 0),
      'letter_sealed_at', (select l.sealed_at from public.christmas_letters l where l.participant_id = v_p.id),
      'selection_status', coalesce(
        (select s.status from public.christmas_selections s where s.chooser_participant_id = v_p.id), 'pending'),
      'clues_released', (
        select count(*) from public.christmas_clues c
        where c.author_participant_id = v_p.id and c.release_at is not null and c.release_at <= now()),
      'celebration_confirmed_at', (
        select cc.confirmed_at from public.christmas_completion_confirmations cc where cc.participant_id = v_p.id),
      -- Datos privados: solo para el propio participante.
      'wishes_saved', case when v_is_me then (
        select count(*) from public.christmas_wishes w where w.owner_participant_id = v_p.id) end,
      'wishes_complete', case when v_is_me then (
        select count(*) from public.christmas_wishes w
        where w.owner_participant_id = v_p.id and w.title is not null and w.reason is not null) end,
      'clues_scheduled', case when v_is_me then (
        select count(*) from public.christmas_clues c
        where c.author_participant_id = v_p.id and c.release_at > now()) end,
      'clues_draft', case when v_is_me then (
        select count(*) from public.christmas_clues c
        where c.author_participant_id = v_p.id and c.release_at is null) end,
      'detail_prepared', case when v_is_me then exists (
        select 1 from public.christmas_secret_details d
        where d.participant_id = v_p.id and d.prepared_at is not null) end,
      'prediction_saved', case when v_is_me then exists (
        select 1 from public.christmas_predictions pr where pr.participant_id = v_p.id) end
    ));
  end loop;

  select count(*) into v_sealed_count
  from public.christmas_letters l where l.exchange_id = v_ex.id and l.sealed_at is not null;
  select count(*) into v_selected_count
  from public.christmas_selections s where s.exchange_id = v_ex.id and s.status = 'confirmed';

  v_stage := case
    when v_ex.completed_at is not null then 'memories'
    when v_ex.letters_revealed_at is null and v_ex.config_confirmed_at is null and v_sealed_count = 0
      then 'configuration'
    when v_ex.letters_revealed_at is null then 'wishes'
    when v_selected_count < 2 then 'selection'
    when christmas_private.celebration_open(v_ex) then 'celebration'
    else 'preparation'
  end;

  return jsonb_build_object(
    'authorized', true,
    'server_now', now(),
    'stage', v_stage,
    'exchange', jsonb_build_object(
      'id', v_ex.id,
      'slug', v_ex.slug,
      'title', v_ex.title,
      'edition_label', v_ex.edition_label,
      'timezone', v_ex.timezone,
      'currency', v_ex.currency,
      'letters_revealed_at', v_ex.letters_revealed_at,
      'completed_at', v_ex.completed_at,
      'celebration_open', christmas_private.celebration_open(v_ex)
    ),
    'config', jsonb_build_object(
      'version', v_ex.config_version,
      'celebration_at', v_ex.celebration_at,
      'budget_max', v_ex.budget_max,
      'wishes_deadline', v_ex.wishes_deadline,
      'gifts_deadline', v_ex.gifts_deadline,
      'description', v_ex.description,
      'proposed_by_role', (select p.role_key from public.christmas_participants p where p.id = v_ex.proposed_by),
      'proposed_at', v_ex.proposed_at,
      'confirmed_at', v_ex.config_confirmed_at,
      'budget_locked', v_sealed_count > 0,
      'editable', v_ex.completed_at is null and not exists (
        select 1 from public.christmas_completion_confirmations cc where cc.exchange_id = v_ex.id)
    ),
    'me', jsonb_build_object(
      'participant_id', v_me.id,
      'role', v_me.role_key,
      'display_name', v_me.display_name,
      'greeting', v_me.greeting,
      'intro_seen', v_me.intro_seen_at is not null,
      'password_change_required', v_me.password_change_required
    ),
    'partner', case when v_partner.id is null then null else jsonb_build_object(
      'participant_id', v_partner.id,
      'role', v_partner.role_key,
      'display_name', v_partner.display_name
    ) end,
    'progress', v_progress
  );
end $$;

-- ---------------------------------------------------------------------
-- INTRODUCCIÓN
-- ---------------------------------------------------------------------
create function public.christmas_mark_intro_seen(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
begin
  update public.christmas_participants
     set intro_seen_at = coalesce(intro_seen_at, now())
   where id = v_me.id;
end $$;

-- ---------------------------------------------------------------------
-- CONTRASEÑA TEMPORAL
-- La app llama a esta función justo después de que la persona cambie su
-- contraseña temporal (supabase.auth.updateUser). Solo afecta a su propia
-- fila y solo puede desactivar la marca, nunca activarla.
-- ---------------------------------------------------------------------
create function public.christmas_acknowledge_password_change(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
begin
  update public.christmas_participants
     set password_change_required = false
   where user_id = v_me.user_id and password_change_required;
end $$;

-- ---------------------------------------------------------------------
-- ETAPA I · CONFIGURACIÓN
-- ---------------------------------------------------------------------
create function public.christmas_propose_configuration(
  p_exchange_id     uuid,
  p_celebration_at  timestamptz,
  p_budget_max      numeric,
  p_wishes_deadline date default null,
  p_gifts_deadline  date default null,
  p_description     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex    public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_desc  text := christmas_private.clean_text(p_description);
  v_today date := christmas_private.local_today(v_ex);
  v_celebration_day date;
  v_any_sealed boolean;
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_completion_confirmations c where c.exchange_id = v_ex.id) then
    perform christmas_private.fail('celebration_in_progress');
  end if;

  if p_celebration_at is null or p_celebration_at <= now() then
    perform christmas_private.fail('invalid_celebration_at');
  end if;
  if p_budget_max is null or p_budget_max <= 0 or p_budget_max > 100000
     or p_budget_max <> round(p_budget_max, 2) then
    perform christmas_private.fail('invalid_budget');
  end if;
  v_celebration_day := (p_celebration_at at time zone v_ex.timezone)::date;
  if p_wishes_deadline is not null and (p_wishes_deadline < v_today or p_wishes_deadline > v_celebration_day) then
    perform christmas_private.fail('invalid_wishes_deadline');
  end if;
  if p_gifts_deadline is not null and (p_gifts_deadline < v_today or p_gifts_deadline > v_celebration_day) then
    perform christmas_private.fail('invalid_gifts_deadline');
  end if;
  if v_desc is not null and char_length(v_desc) > 1000 then
    perform christmas_private.fail('invalid_description');
  end if;

  -- Una vez sellada alguna carta, el presupuesto y la fecha límite de
  -- deseos quedan fijos: cambiarlos alteraría un intercambio ya iniciado.
  select exists (
    select 1 from public.christmas_letters l where l.exchange_id = v_ex.id and l.sealed_at is not null
  ) into v_any_sealed;
  if v_any_sealed and (
       p_budget_max is distinct from v_ex.budget_max
    or p_wishes_deadline is distinct from v_ex.wishes_deadline) then
    perform christmas_private.fail('config_fields_locked');
  end if;

  if v_ex.config_version > 0
     and p_celebration_at = v_ex.celebration_at
     and p_budget_max = v_ex.budget_max
     and p_wishes_deadline is not distinct from v_ex.wishes_deadline
     and p_gifts_deadline is not distinct from v_ex.gifts_deadline
     and v_desc is not distinct from v_ex.description then
    perform christmas_private.fail('config_unchanged');
  end if;

  update public.christmas_exchanges
     set config_version = config_version + 1,
         celebration_at = p_celebration_at,
         budget_max = p_budget_max,
         wishes_deadline = p_wishes_deadline,
         gifts_deadline = p_gifts_deadline,
         description = v_desc,
         proposed_by = v_me.id,
         proposed_at = now(),
         config_confirmed_at = null
   where id = v_ex.id
   returning * into v_ex;

  -- Quien propone acepta implícitamente su propia propuesta. Las
  -- confirmaciones de versiones anteriores dejan de ser válidas.
  insert into public.christmas_configuration_confirmations as c
    (exchange_id, participant_id, config_version, confirmed_at)
  values (v_ex.id, v_me.id, v_ex.config_version, now())
  on conflict (participant_id) do update
    set config_version = excluded.config_version, confirmed_at = excluded.confirmed_at;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('config_version', v_ex.config_version);
end $$;

create function public.christmas_confirm_configuration(p_exchange_id uuid, p_config_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_confirmations int;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.config_version = 0 then
    perform christmas_private.fail('no_proposal');
  end if;
  -- Evita confirmar una versión que la pareja acaba de modificar.
  if p_config_version is distinct from v_ex.config_version then
    perform christmas_private.fail('config_version_mismatch');
  end if;

  insert into public.christmas_configuration_confirmations as c
    (exchange_id, participant_id, config_version, confirmed_at)
  values (v_ex.id, v_me.id, v_ex.config_version, now())
  on conflict (participant_id) do update
    set config_version = excluded.config_version, confirmed_at = excluded.confirmed_at;

  select count(*) into v_confirmations
  from public.christmas_configuration_confirmations c
  where c.exchange_id = v_ex.id and c.config_version = v_ex.config_version;

  if v_confirmations = 2 and v_ex.config_confirmed_at is null then
    update public.christmas_exchanges set config_confirmed_at = now() where id = v_ex.id;
  end if;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('confirmed_by_both', v_confirmations = 2);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA II · DESEOS
-- p_data: { title, reason, reference_url, approx_price, color,
--           size_label, model, notes, image_path }
-- ---------------------------------------------------------------------
create function public.christmas_save_wish(p_exchange_id uuid, p_wish_id uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_wishes;
  v_position smallint;
  v_title text := christmas_private.clean_text(p_data ->> 'title');
  v_reason text := christmas_private.clean_text(p_data ->> 'reason');
  v_url text := christmas_private.clean_url(p_data ->> 'reference_url');
  v_price numeric := christmas_private.clean_price(p_data ->> 'approx_price');
  v_image text := christmas_private.clean_own_path(p_data ->> 'image_path', v_me, 'wishes');
begin
  perform christmas_private.assert_open(v_ex);
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    perform christmas_private.fail('invalid_data');
  end if;
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_sealed');
  end if;

  if p_wish_id is null then
    select min(g)::smallint into v_position
    from generate_series(1, 3) g
    where not exists (
      select 1 from public.christmas_wishes w where w.owner_participant_id = v_me.id and w.position = g);
    if v_position is null then
      perform christmas_private.fail('wish_limit_reached');
    end if;

    insert into public.christmas_wishes (
      exchange_id, owner_participant_id, position, title, reason, reference_url,
      approx_price, color, size_label, model, notes, image_path)
    values (
      v_ex.id, v_me.id, v_position, v_title, v_reason, v_url, v_price,
      christmas_private.clean_text(p_data ->> 'color'),
      christmas_private.clean_text(p_data ->> 'size_label'),
      christmas_private.clean_text(p_data ->> 'model'),
      christmas_private.clean_text(p_data ->> 'notes'),
      v_image)
    returning * into v_row;
  else
    update public.christmas_wishes w
       set title = v_title,
           reason = v_reason,
           reference_url = v_url,
           approx_price = v_price,
           color = christmas_private.clean_text(p_data ->> 'color'),
           size_label = christmas_private.clean_text(p_data ->> 'size_label'),
           model = christmas_private.clean_text(p_data ->> 'model'),
           notes = christmas_private.clean_text(p_data ->> 'notes'),
           image_path = v_image
     where w.id = p_wish_id and w.owner_participant_id = v_me.id
    returning * into v_row;
    if not found then
      perform christmas_private.fail('wish_not_found');
    end if;
  end if;

  return to_jsonb(v_row);
end $$;

create function public.christmas_delete_wish(p_exchange_id uuid, p_wish_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_wishes;
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_sealed');
  end if;
  delete from public.christmas_wishes w
   where w.id = p_wish_id and w.owner_participant_id = v_me.id
  returning * into v_row;
  if not found then
    perform christmas_private.fail('wish_not_found');
  end if;
  -- El cliente usa image_path para borrar la imagen huérfana de Storage.
  return jsonb_build_object('image_path', v_row.image_path);
end $$;

-- Reordenamiento visual (sin prioridad). p_wish_ids debe contener
-- exactamente los deseos propios, en el nuevo orden.
create function public.christmas_reorder_wishes(p_exchange_id uuid, p_wish_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_own uuid[];
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_sealed');
  end if;
  select coalesce(array_agg(w.id order by w.id), '{}') into v_own
  from public.christmas_wishes w where w.owner_participant_id = v_me.id;

  if p_wish_ids is null
     or cardinality(p_wish_ids) <> cardinality(v_own)
     or (select array_agg(x order by x) from unnest(p_wish_ids) x) is distinct from v_own
     or (select count(distinct x) from unnest(p_wish_ids) x) <> cardinality(p_wish_ids) then
    perform christmas_private.fail('invalid_order');
  end if;

  set constraints public.christmas_wishes_owner_position_key deferred;
  update public.christmas_wishes w
     set position = array_position(p_wish_ids, w.id)
   where w.owner_participant_id = v_me.id;
end $$;

-- ---------------------------------------------------------------------
-- ETAPA III · SELLADO
-- ---------------------------------------------------------------------
create function public.christmas_seal_letter(p_exchange_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me      public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex      public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_partner public.christmas_participants := christmas_private.partner_of(v_me);
  v_total   int;
  v_complete int;
  v_revealed boolean := false;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.config_confirmed_at is null then
    perform christmas_private.fail('config_not_confirmed');
  end if;
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_already_sealed');
  end if;

  select count(*), count(*) filter (where w.title is not null and w.reason is not null)
    into v_total, v_complete
  from public.christmas_wishes w where w.owner_participant_id = v_me.id;
  if v_total <> 3 or v_complete <> 3 then
    perform christmas_private.fail('letter_incomplete');
  end if;

  if exists (
    select 1 from public.christmas_wishes w
    where w.owner_participant_id = v_me.id and w.approx_price > v_ex.budget_max) then
    perform christmas_private.fail('price_over_budget');
  end if;

  insert into public.christmas_letters as l (participant_id, exchange_id, sealed_at)
  values (v_me.id, v_ex.id, now())
  on conflict (participant_id) do update set sealed_at = now();

  if v_partner.id is not null and exists (
    select 1 from public.christmas_letters l where l.participant_id = v_partner.id and l.sealed_at is not null) then
    update public.christmas_exchanges set letters_revealed_at = now() where id = v_ex.id;
    v_revealed := true;
  end if;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('revealed', v_revealed);
end $$;

create function public.christmas_unseal_letter(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.letters_revealed_at is not null then
    perform christmas_private.fail('letters_revealed');
  end if;
  update public.christmas_letters l set sealed_at = null
   where l.participant_id = v_me.id and l.sealed_at is not null;
  if not found then
    perform christmas_private.fail('letter_not_sealed');
  end if;
  perform christmas_private.touch(v_ex.id);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA V · ELECCIÓN SECRETA
-- ---------------------------------------------------------------------
create function public.christmas_confirm_selection(p_exchange_id uuid, p_wish_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex   public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_wish public.christmas_wishes;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.letters_revealed_at is null then
    perform christmas_private.fail('letters_not_revealed');
  end if;

  select w.* into v_wish from public.christmas_wishes w
  where w.id = p_wish_id and w.exchange_id = v_ex.id;
  if not found then
    perform christmas_private.fail('wish_not_found');
  end if;
  if v_wish.owner_participant_id = v_me.id then
    perform christmas_private.fail('cannot_choose_own_wish');
  end if;

  if exists (
    select 1 from public.christmas_selections s
    where s.chooser_participant_id = v_me.id and s.status = 'confirmed') then
    perform christmas_private.fail('selection_already_confirmed');
  end if;

  insert into public.christmas_selections as s
    (chooser_participant_id, exchange_id, wish_id, status, confirmed_at)
  values (v_me.id, v_ex.id, v_wish.id, 'confirmed', now())
  on conflict (chooser_participant_id) do update
    set wish_id = excluded.wish_id, status = 'confirmed', confirmed_at = now();

  perform christmas_private.touch(v_ex.id);
end $$;

create function public.christmas_reopen_selection(p_exchange_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_reason text := christmas_private.clean_text(p_reason);
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_completion_confirmations c where c.exchange_id = v_ex.id) then
    perform christmas_private.fail('celebration_in_progress');
  end if;
  if v_reason is not null and char_length(v_reason) > 300 then
    perform christmas_private.fail('invalid_data');
  end if;
  update public.christmas_selections s
     set status = 'reopened', reopened_at = now(), reopen_count = reopen_count + 1, reopen_reason = v_reason
   where s.chooser_participant_id = v_me.id and s.status = 'confirmed';
  if not found then
    perform christmas_private.fail('selection_not_confirmed');
  end if;
  perform christmas_private.touch(v_ex.id);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA VI · PISTAS
-- p_kind: song | image | riddle
-- p_data: { song_title, song_artist, link_url, comment, image_path, riddle_text }
-- ---------------------------------------------------------------------
create function public.christmas_save_clue(p_exchange_id uuid, p_kind text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_clues;
  v_song_title text; v_song_artist text; v_link text; v_image text; v_riddle text;
  v_comment text := christmas_private.clean_text(p_data ->> 'comment');
begin
  perform christmas_private.assert_open(v_ex);
  if p_kind is null or p_kind not in ('song', 'image', 'riddle') then
    perform christmas_private.fail('invalid_clue_kind');
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    perform christmas_private.fail('invalid_data');
  end if;
  if not exists (select 1 from public.christmas_selections s where s.chooser_participant_id = v_me.id) then
    perform christmas_private.fail('selection_required');
  end if;
  if exists (
    select 1 from public.christmas_clues c
    where c.author_participant_id = v_me.id and c.kind = p_kind
      and c.release_at is not null and c.release_at <= now()) then
    perform christmas_private.fail('clue_already_released');
  end if;

  if p_kind = 'song' then
    v_song_title := christmas_private.clean_text(p_data ->> 'song_title');
    v_song_artist := christmas_private.clean_text(p_data ->> 'song_artist');
    v_link := christmas_private.clean_url(p_data ->> 'link_url');
  elsif p_kind = 'image' then
    v_image := christmas_private.clean_own_path(p_data ->> 'image_path', v_me, 'clues');
  else
    v_riddle := christmas_private.clean_text(p_data ->> 'riddle_text');
  end if;

  insert into public.christmas_clues as c (
    exchange_id, author_participant_id, kind, song_title, song_artist, link_url,
    comment, image_path, riddle_text)
  values (v_ex.id, v_me.id, p_kind, v_song_title, v_song_artist, v_link, v_comment, v_image, v_riddle)
  on conflict (author_participant_id, kind) do update
    set song_title = excluded.song_title,
        song_artist = excluded.song_artist,
        link_url = excluded.link_url,
        comment = excluded.comment,
        image_path = excluded.image_path,
        riddle_text = excluded.riddle_text
  returning * into v_row;

  return to_jsonb(v_row);
end $$;

-- p_release_at NULL = publicar ahora; fecha futura = programar.
-- La hora válida es siempre la del servidor.
create function public.christmas_publish_clue(p_exchange_id uuid, p_kind text, p_release_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_clues;
  v_release timestamptz;
begin
  perform christmas_private.assert_open(v_ex);
  if not exists (select 1 from public.christmas_selections s where s.chooser_participant_id = v_me.id) then
    perform christmas_private.fail('selection_required');
  end if;
  select c.* into v_row from public.christmas_clues c
  where c.author_participant_id = v_me.id and c.kind = p_kind for update;
  if not found then
    perform christmas_private.fail('clue_not_found');
  end if;
  if v_row.release_at is not null and v_row.release_at <= now() then
    perform christmas_private.fail('clue_already_released');
  end if;
  if (v_row.kind = 'song' and (v_row.song_title is null or v_row.song_artist is null))
     or (v_row.kind = 'image' and v_row.image_path is null)
     or (v_row.kind = 'riddle' and v_row.riddle_text is null) then
    perform christmas_private.fail('clue_incomplete');
  end if;

  if p_release_at is null or p_release_at <= now() then
    if p_release_at is not null and p_release_at < now() - interval '5 minutes' then
      perform christmas_private.fail('release_in_past');
    end if;
    v_release := now();
  elsif p_release_at > now() + interval '90 days' then
    perform christmas_private.fail('release_too_far');
  else
    v_release := p_release_at;
  end if;

  update public.christmas_clues c set release_at = v_release where c.id = v_row.id;

  -- Solo se avisa cuando la pista ya es visible: programar una pista no
  -- debe generar ninguna señal para el receptor.
  if v_release <= now() then
    perform christmas_private.touch(v_ex.id);
  end if;
  return jsonb_build_object('release_at', v_release);
end $$;

create function public.christmas_unpublish_clue(p_exchange_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
begin
  perform christmas_private.assert_open(v_ex);
  update public.christmas_clues c set release_at = null
   where c.author_participant_id = v_me.id and c.kind = p_kind and c.release_at > now();
  if not found then
    perform christmas_private.fail('clue_not_scheduled');
  end if;
end $$;

create function public.christmas_delete_clue(p_exchange_id uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_clues;
begin
  perform christmas_private.assert_open(v_ex);
  delete from public.christmas_clues c
   where c.author_participant_id = v_me.id and c.kind = p_kind
     and (c.release_at is null or c.release_at > now())
  returning * into v_row;
  if not found then
    perform christmas_private.fail('clue_not_deletable');
  end if;
  return jsonb_build_object('image_path', v_row.image_path);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA VII · DETALLE Y PREDICCIÓN (privados)
-- ---------------------------------------------------------------------
create function public.christmas_set_secret_detail(p_exchange_id uuid, p_prepared boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_note text := christmas_private.clean_text(p_note);
begin
  perform christmas_private.assert_open(v_ex);
  if v_note is not null and char_length(v_note) > 500 then
    perform christmas_private.fail('invalid_data');
  end if;
  insert into public.christmas_secret_details as d (participant_id, exchange_id, prepared_at, private_note)
  values (v_me.id, v_ex.id, case when p_prepared then now() end, v_note)
  on conflict (participant_id) do update
    set prepared_at = case when p_prepared then coalesce(d.prepared_at, now()) end,
        private_note = excluded.private_note;
end $$;

create function public.christmas_save_prediction(p_exchange_id uuid, p_wish_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_note text := christmas_private.clean_text(p_note);
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.letters_revealed_at is null then
    perform christmas_private.fail('letters_not_revealed');
  end if;
  if p_wish_id is not null and not exists (
    select 1 from public.christmas_wishes w where w.id = p_wish_id and w.owner_participant_id = v_me.id) then
    perform christmas_private.fail('invalid_prediction');
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    perform christmas_private.fail('invalid_data');
  end if;
  insert into public.christmas_predictions as pr (participant_id, exchange_id, predicted_wish_id, note)
  values (v_me.id, v_ex.id, p_wish_id, v_note)
  on conflict (participant_id) do update
    set predicted_wish_id = excluded.predicted_wish_id, note = excluded.note;
end $$;

-- ---------------------------------------------------------------------
-- ETAPA VIII · CELEBRACIÓN (confirmación bilateral)
-- ---------------------------------------------------------------------
create function public.christmas_confirm_celebration(p_exchange_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_count int;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.config_confirmed_at is null then
    perform christmas_private.fail('config_not_confirmed');
  end if;
  if (select count(*) from public.christmas_selections s
      where s.exchange_id = v_ex.id and s.status = 'confirmed') < 2 then
    perform christmas_private.fail('selections_pending');
  end if;
  if not christmas_private.celebration_open(v_ex) then
    perform christmas_private.fail('celebration_not_open');
  end if;

  insert into public.christmas_completion_confirmations (participant_id, exchange_id)
  values (v_me.id, v_ex.id)
  on conflict (participant_id) do nothing;

  select count(*) into v_count
  from public.christmas_completion_confirmations c where c.exchange_id = v_ex.id;
  if v_count = 2 then
    update public.christmas_exchanges set completed_at = now() where id = v_ex.id;
  end if;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('completed', v_count = 2);
end $$;

create function public.christmas_withdraw_celebration(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
begin
  perform christmas_private.assert_open(v_ex);
  delete from public.christmas_completion_confirmations c where c.participant_id = v_me.id;
  if not found then
    perform christmas_private.fail('celebration_not_confirmed');
  end if;
  perform christmas_private.touch(v_ex.id);
end $$;

-- ---------------------------------------------------------------------
-- RECUERDO FINAL (única escritura permitida tras completar)
-- ---------------------------------------------------------------------
create function public.christmas_save_memory(p_exchange_id uuid, p_reflection text, p_photo_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex    public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_text  text := christmas_private.clean_text(p_reflection);
  v_photo text := christmas_private.clean_own_path(p_photo_path, v_me, 'memories');
  v_prev  text;
begin
  if v_ex.completed_at is null then
    perform christmas_private.fail('exchange_not_completed');
  end if;
  if v_text is not null and char_length(v_text) > 2000 then
    perform christmas_private.fail('invalid_data');
  end if;
  select m.photo_path into v_prev from public.christmas_memories m where m.participant_id = v_me.id;
  insert into public.christmas_memories as m (participant_id, exchange_id, reflection, photo_path)
  values (v_me.id, v_ex.id, v_text, v_photo)
  on conflict (participant_id) do update
    set reflection = excluded.reflection, photo_path = excluded.photo_path;
  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object(
    'previous_photo_path', case when v_prev is distinct from v_photo then v_prev end);
end $$;

-- ---------------------------------------------------------------------
-- Privilegios: Supabase concede EXECUTE a anon por defecto en public.
-- Se revoca y solo authenticated puede invocar estas funciones.
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'christmas\_%'
  loop
    execute format('revoke all on function %s from public, anon', r.fn);
    execute format('grant execute on function %s to authenticated', r.fn);
  end loop;
end $$;

-- >>> 20261202120400_christmas_04_rls_policies.sql
-- =====================================================================
-- 04 · POLÍTICAS RLS (solo lectura)
-- ---------------------------------------------------------------------
-- No existen políticas INSERT/UPDATE/DELETE: los roles de la API tampoco
-- tienen esos privilegios (migración 01). Toda escritura pasa por RPC.
-- Las funciones auxiliares se envuelven en (select ...) para que Postgres
-- las evalúe una sola vez por consulta.
-- =====================================================================

-- Intercambio: solo sus participantes.
create policy christmas_exchanges_select on public.christmas_exchanges
  for select to authenticated
  using ((select christmas_private.is_participant(id)));

-- Participantes: ambos se ven entre sí (sin user_id, ver grants de columna).
create policy christmas_participants_select on public.christmas_participants
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Confirmaciones de configuración: estado compartible.
create policy christmas_config_confirmations_select on public.christmas_configuration_confirmations
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Cartas: solo fecha de sellado, compartible.
create policy christmas_letters_select on public.christmas_letters
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Deseos: los propios siempre; los de la pareja solo tras el doble sellado.
create policy christmas_wishes_select on public.christmas_wishes
  for select to authenticated
  using (
    owner_participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.letters_revealed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Elección secreta: solo su autor, hasta completar el intercambio.
create policy christmas_selections_select on public.christmas_selections
  for select to authenticated
  using (
    chooser_participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.is_completed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Pistas: el autor siempre; el receptor solo cuando release_at <= now()
-- (hora del servidor, no del dispositivo).
create policy christmas_clues_select on public.christmas_clues
  for select to authenticated
  using (
    author_participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      release_at is not null
      and release_at <= now()
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Predicciones: privadas hasta completar.
create policy christmas_predictions_select on public.christmas_predictions
  for select to authenticated
  using (
    participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.is_completed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Detalle secreto: siempre privado.
create policy christmas_secret_details_select on public.christmas_secret_details
  for select to authenticated
  using (participant_id = (select christmas_private.current_participant_id(exchange_id)));

-- Confirmaciones de celebración: compartibles.
create policy christmas_completion_confirmations_select on public.christmas_completion_confirmations
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Recuerdos: los propios siempre; los de la pareja tras completar.
create policy christmas_memories_select on public.christmas_memories
  for select to authenticated
  using (
    participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.is_completed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Pulso (Realtime): solo participantes.
create policy christmas_exchange_pulse_select on public.christmas_exchange_pulse
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- >>> 20261202120500_christmas_05_storage.sql
-- =====================================================================
-- 05 · STORAGE PRIVADO
-- ---------------------------------------------------------------------
-- Bucket privado con límite de 5 MB y solo imágenes WebP/JPEG/PNG.
--
-- Rutas:
--   {exchange_id}/{participant_id}/wishes/{uuid}.webp    imágenes de deseos
--   {exchange_id}/{participant_id}/clues/{uuid}.webp     pista visual
--   {exchange_id}/{participant_id}/memories/{uuid}.webp  foto del recuerdo
--   {exchange_id}/shared/characters/{nombre}.webp        Polar, Sapi, Copito
--
-- IMPORTANTE (proyecto compartido): en Postgres las políticas PERMISIVAS
-- se combinan con OR. Si otra aplicación tiene una política amplia sobre
-- storage.objects (p. ej. "authenticated puede leer todo"), también
-- abriría este bucket. Por eso, además de las políticas permisivas, se
-- añaden políticas RESTRICTIVAS (combinadas con AND) que solo afectan a
-- filas de este bucket: para cualquier otro bucket la condición es TRUE y
-- el comportamiento de las demás aplicaciones no cambia.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('christmas-private', 'christmas-private', false, 5242880,
        array['image/webp', 'image/jpeg', 'image/png']);

-- ---- Políticas permisivas (conceden acceso) -------------------------
create policy christmas_private_select on storage.objects
  for select to authenticated
  using (bucket_id = 'christmas-private' and christmas_private.storage_can_read(name));

create policy christmas_private_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'christmas-private' and christmas_private.storage_can_insert(name));

create policy christmas_private_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'christmas-private' and christmas_private.storage_can_delete(name));

-- ---- Políticas restrictivas (garantía ante políticas ajenas) --------
-- CASE garantiza que las funciones solo se evalúan para este bucket.
create policy christmas_guard_select on storage.objects
  as restrictive for select to public
  using (case when bucket_id = 'christmas-private'
              then christmas_private.storage_can_read(name) else true end);

create policy christmas_guard_insert on storage.objects
  as restrictive for insert to public
  with check (case when bucket_id = 'christmas-private'
                   then christmas_private.storage_can_insert(name) else true end);

-- Los archivos no se sobrescriben: cada subida usa un nombre nuevo.
create policy christmas_guard_update on storage.objects
  as restrictive for update to public
  using (bucket_id <> 'christmas-private')
  with check (bucket_id <> 'christmas-private');

create policy christmas_guard_delete on storage.objects
  as restrictive for delete to public
  using (case when bucket_id = 'christmas-private'
              then christmas_private.storage_can_delete(name) else true end);

-- >>> 20261202120600_christmas_06_realtime_seed.sql
-- =====================================================================
-- 06 · REALTIME Y EDICIÓN 2026
-- =====================================================================

-- Realtime: solo se publica la tabla de pulso (un contador sin datos
-- privados). Las tablas con secretos NO se añaden a la publicación, de
-- modo que Realtime no puede filtrar información aunque fallara alguna
-- comprobación. Añadir una tabla a la publicación no afecta a otras apps.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'No existe la publicación supabase_realtime: la sincronización en vivo quedará desactivada (la app sigue funcionando recargando el estado).';
  elsif exists (select 1 from pg_publication where pubname = 'supabase_realtime' and puballtables) then
    raise notice 'supabase_realtime publica todas las tablas; no se modifica.';
  else
    alter publication supabase_realtime add table public.christmas_exchange_pulse;
  end if;
end $$;

-- Edición Weihnachten 2026. La configuración (fecha, presupuesto) queda
-- pendiente: la acordarán Martin y Alison desde la aplicación.
insert into public.christmas_exchanges (slug, title, edition_label)
values ('weihnachten-2026', 'El arte de desear', 'Weihnachten 2026');

insert into public.christmas_exchange_pulse (exchange_id)
select id from public.christmas_exchanges where slug = 'weihnachten-2026';

-- >>> 20261203120000_christmas_07_selection_reason_privacy.sql
-- =====================================================================
-- El arte de desear · 07 · Privacidad del motivo de reapertura (Fase 3)
-- ---------------------------------------------------------------------
-- Tras completar el intercambio, ambos pueden leer las elecciones para el
-- recuerdo final. El motivo opcional de una reapertura («está agotado»)
-- se presentó como privado: se retira el permiso de lectura sobre esa
-- columna. Las RPC (SECURITY DEFINER) no se ven afectadas.
--
-- Aditivo y repetible: solo cambia privilegios de una tabla christmas_*.
-- No borra datos ni toca objetos de otras aplicaciones.
-- =====================================================================

revoke select on public.christmas_selections from authenticated;
grant select (
  chooser_participant_id, exchange_id, wish_id, status,
  confirmed_at, reopened_at, reopen_count, created_at, updated_at
) on public.christmas_selections to authenticated;

commit;

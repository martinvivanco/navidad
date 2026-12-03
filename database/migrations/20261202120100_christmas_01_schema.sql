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

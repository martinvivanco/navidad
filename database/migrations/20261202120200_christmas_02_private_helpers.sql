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

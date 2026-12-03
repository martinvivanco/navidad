-- =====================================================================
-- REGISTRAR A MARTIN Y ALISON COMO PARTICIPANTES
-- ---------------------------------------------------------------------
-- Ejecutar en Supabase → SQL Editor DESPUÉS de que ambas cuentas existan
-- en Authentication → Users (creadas, invitadas o reutilizadas).
--
-- 1. Sustituye los dos marcadores <...> SOLO en el SQL Editor.
--    NO guardes este archivo con correos reales ni lo subas a GitHub.
-- 2. Ejecuta. El bloque busca el UUID de cada cuenta en auth.users y lo
--    registra en christmas_participants. La autorización de la app se basa
--    exclusivamente en ese UUID.
--
-- Es idempotente: si un participante ya está registrado con el mismo UUID,
-- no hace nada; si el rol ya está ocupado por OTRA cuenta, aborta.
-- =====================================================================

do $$
declare
  -- ⬇️ Rellena aquí (solo en el SQL Editor) ⬇️
  -- Sustituye TODO el texto <...>, signos incluidos: 'correo@ejemplo.com'
  v_martin_email text := '<CORREO_DE_MARTIN>';
  v_alison_email text := '<CORREO_DE_ALISON>';
  -- ⬆️ ------------------------------------ ⬆️

  v_exchange uuid;
  r record;
  v_email text;
  v_user uuid;
  v_existing uuid;
begin
  select id into v_exchange from public.christmas_exchanges where slug = 'weihnachten-2026';
  if v_exchange is null then
    raise exception 'No existe el intercambio weihnachten-2026. ¿Aplicaste las migraciones?';
  end if;

  for r in
    select * from (values
      ('martin', v_martin_email, 'Martin', 'Willkommen, Martin'),
      ('alison', v_alison_email, 'Alison', 'Willkommen, meine Liebe')
    ) as t(role_key, email, display_name, greeting)
  loop
    -- Tolera espacios y los signos < > del marcador si quedaron al sustituirlo.
    v_email := lower(btrim(r.email, E' \t<>'));
    if v_email like '%correo_de_%' then
      raise exception 'Falta sustituir el marcador del correo de %.', r.display_name;
    end if;
    if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'El correo de % no es válido. Recibido: [%]. Escríbelo solo entre comillas simples.', r.display_name, r.email;
    end if;

    select u.id into v_user from auth.users u where lower(u.email) = v_email;
    if v_user is null then
      raise exception 'No existe ninguna cuenta con el correo [%] (%). Créala primero en Authentication → Users.', v_email, r.display_name;
    end if;
    if exists (
      select 1 from public.christmas_participants p
      join public.christmas_exchanges e on e.id = p.exchange_id
      where e.slug = 'prueba-2026' and p.user_id = v_user) then
      raise exception 'La cuenta indicada para % es una cuenta de PRUEBA. Usa la cuenta real.', r.display_name;
    end if;

    select p.user_id into v_existing
    from public.christmas_participants p
    where p.exchange_id = v_exchange and p.role_key = r.role_key;

    if v_existing is null then
      insert into public.christmas_participants (exchange_id, user_id, role_key, display_name, greeting)
      values (v_exchange, v_user, r.role_key, r.display_name, r.greeting);
      raise notice 'Registrado %: %', r.display_name, v_user;
    elsif v_existing = v_user then
      raise notice '% ya estaba registrado con esta cuenta: %', r.display_name, v_user;
    else
      raise exception '% ya está registrado con OTRA cuenta (%). Revisa antes de continuar.', r.display_name, v_existing;
    end if;
  end loop;
end $$;

-- Verificación: debe mostrar exactamente dos filas.
select p.role_key, p.display_name, p.greeting, p.user_id, u.email,
       u.email_confirmed_at is not null as cuenta_activada,
       u.last_sign_in_at
from public.christmas_participants p
join public.christmas_exchanges e on e.id = p.exchange_id and e.slug = 'weihnachten-2026'
join auth.users u on u.id = p.user_id
order by p.role_key;


-- =====================================================================
-- OPCIONAL · Corregir la cuenta asociada a un rol
-- Solo es posible mientras esa persona no tenga datos en el intercambio
-- (las claves foráneas con ON DELETE RESTRICT lo impiden después).
-- =====================================================================
-- update public.christmas_participants
--    set user_id = (select id from auth.users where lower(email) = lower('<CORREO_CORRECTO>'))
--  where role_key = '<martin|alison>'
--    and exchange_id = (select id from public.christmas_exchanges where slug = 'weihnachten-2026');

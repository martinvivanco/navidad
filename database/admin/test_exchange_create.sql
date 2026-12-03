-- =====================================================================
-- EDICIÓN DE PRUEBA · CREAR
-- ---------------------------------------------------------------------
-- Crea una edición aislada 'prueba-2026' y registra dos cuentas de PRUEBA
-- como sus participantes. La edición real 'weihnachten-2026' no se toca.
--
-- Requisitos: las dos cuentas de prueba existen en Authentication → Users
-- (Add user → Create new user, con Auto Confirm User).
--
-- La app se abre sobre esta edición con:
--   https://martinvivanco.github.io/navidad/?edicion=prueba-2026
-- Ejecutar de nuevo es seguro (idempotente).
-- =====================================================================

do $$
declare
  -- ⬇️ Correos de las cuentas de PRUEBA (no las reales) ⬇️
  -- Sustituye TODO el texto <...>, signos incluidos. Ejemplo:
  --   v_test_martin text := 'tucorreo+navidad-a@gmail.com';
  v_test_martin text := '<CORREO_PRUEBA_ROL_MARTIN>';
  v_test_alison text := '<CORREO_PRUEBA_ROL_ALISON>';
  -- ⬆️ ------------------------------------------------ ⬆️
  v_exchange uuid;
  r record;
  v_email text;
  v_user uuid;
  v_existing uuid;
begin
  insert into public.christmas_exchanges (slug, title, edition_label)
  values ('prueba-2026', 'El arte de desear', 'Prueba 2026')
  on conflict (slug) do nothing;
  select id into v_exchange from public.christmas_exchanges where slug = 'prueba-2026';

  insert into public.christmas_exchange_pulse (exchange_id) values (v_exchange)
  on conflict (exchange_id) do nothing;

  for r in
    select * from (values
      ('martin', v_test_martin, 'Martin (prueba)', 'Willkommen, Martin · prueba'),
      ('alison', v_test_alison, 'Alison (prueba)', 'Willkommen, meine Liebe · prueba')
    ) as t(role_key, email, display_name, greeting)
  loop
    -- Tolera espacios y los signos < > del marcador si quedaron al sustituirlo.
    v_email := lower(btrim(r.email, E' \t<>'));
    if v_email like '%correo_prueba%' then
      raise exception 'Falta sustituir el marcador del rol % por el correo de la cuenta de prueba.', r.role_key;
    end if;
    if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'El correo del rol % no es válido. Recibido: [%]. Escríbelo solo entre comillas simples, por ejemplo ''tucorreo+navidad-a@gmail.com''.', r.role_key, r.email;
    end if;
    select u.id into v_user from auth.users u where lower(u.email) = v_email;
    if v_user is null then
      raise exception 'No existe ninguna cuenta con el correo [%] (rol %). Revisa que coincida exactamente con Authentication → Users.', v_email, r.role_key;
    end if;
    if exists (
      select 1 from public.christmas_participants p
      join public.christmas_exchanges e on e.id = p.exchange_id
      where e.slug = 'weihnachten-2026' and p.user_id = v_user) then
      raise exception 'La cuenta % ya participa en la edición real. Usa cuentas exclusivas de prueba.', v_email;
    end if;

    select p.user_id into v_existing from public.christmas_participants p
    where p.exchange_id = v_exchange and p.role_key = r.role_key;
    if v_existing is null then
      insert into public.christmas_participants (exchange_id, user_id, role_key, display_name, greeting)
      values (v_exchange, v_user, r.role_key, r.display_name, r.greeting);
    elsif v_existing <> v_user then
      raise exception 'El rol % de prueba ya está ocupado por otra cuenta.', r.role_key;
    end if;
  end loop;

  raise notice 'Edición de prueba lista. exchange_id = %', v_exchange;
end $$;

select e.slug, e.id as exchange_id, p.role_key, p.display_name, u.email
from public.christmas_exchanges e
join public.christmas_participants p on p.exchange_id = e.id
join auth.users u on u.id = p.user_id
where e.slug = 'prueba-2026'
order by p.role_key;

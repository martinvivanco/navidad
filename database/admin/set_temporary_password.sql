-- =====================================================================
-- ASIGNAR UNA CONTRASEÑA TEMPORAL (alta o recuperación SIN correo)
-- ---------------------------------------------------------------------
-- Úsalo cuando alguien olvide su contraseña y el proyecto no tenga SMTP
-- propio. Afecta exclusivamente a la cuenta indicada: no cambia ninguna
-- configuración global.
--
-- 1. Sustituye los dos marcadores SOLO en el SQL Editor (no guardes este
--    archivo con datos reales ni lo subas a GitHub).
-- 2. Ejecuta y entrega la contraseña temporal por un canal privado.
-- 3. En su siguiente acceso, la app obligará a elegir una contraseña nueva.
--
-- Nota: el historial del SQL Editor puede conservar el texto de la
-- consulta. Por eso la contraseña es temporal y debe cambiarse al entrar.
-- =====================================================================

do $$
declare
  -- ⬇️ Rellena aquí (solo en el SQL Editor) ⬇️
  -- Sustituye TODO el texto <...>, signos incluidos.
  v_email    text := '<CORREO_DE_LA_CUENTA>';
  v_password text := '<CONTRASEÑA_TEMPORAL_DE_AL_MENOS_12_CARACTERES>';
  -- ⬆️ ------------------------------------ ⬆️
  v_user uuid;
  v_flagged int;
begin
  v_email := lower(btrim(v_email, E' \t<>'));
  if v_email like '%correo_de_la_cuenta%' or v_password like '<CONTRASE%' then
    raise exception 'Sustituye los dos marcadores (texto <...> completo, signos incluidos) antes de ejecutar.';
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'El correo no es válido. Recibido: [%].', v_email;
  end if;
  if char_length(v_password) < 12 then
    raise exception 'La contraseña temporal debe tener al menos 12 caracteres.';
  end if;

  select u.id into v_user from auth.users u where lower(u.email) = v_email;
  if v_user is null then
    raise exception 'No existe ninguna cuenta con el correo [%]. Revisa Authentication → Users.', v_email;
  end if;

  -- Mismo formato bcrypt que usa Supabase Auth.
  update auth.users
     set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         updated_at = now()
   where id = v_user;

  update public.christmas_participants
     set password_change_required = true
   where user_id = v_user;
  get diagnostics v_flagged = row_count;

  raise notice 'Contraseña temporal asignada a %. Cambio obligatorio marcado en % participación(es).', v_user, v_flagged;
  if v_flagged = 0 then
    raise notice 'La cuenta aún no está registrada como participante: el cambio obligatorio se aplicará si la registras después y ejecutas este script de nuevo.';
  end if;
end $$;

-- Resultado visible en el SQL Editor (que no muestra los NOTICE):
-- participantes con el cambio de contraseña pendiente, por edición.
select e.slug, p.role_key, p.display_name, p.password_change_required as cambio_obligatorio_pendiente
from public.christmas_participants p
join public.christmas_exchanges e on e.id = p.exchange_id
where p.password_change_required
order by e.slug, p.role_key;

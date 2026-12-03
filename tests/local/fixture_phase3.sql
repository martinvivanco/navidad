-- =====================================================================
-- Fixture LOCAL para la Fase 3 (solo entorno de pruebas local).
-- Lleva la edición 'prueba-2026' hasta: acuerdo confirmado, dos cartas
-- selladas y reveladas, y la elección de Alison confirmada. Martin aún no
-- ha elegido (la prueba E2E lo hace desde la interfaz).
-- Todo pasa por las RPC reales, con la identidad de cada participante.
-- =====================================================================
create function pg_temp.as_user(p_role text) returns void language plpgsql as $$
declare v_uid uuid;
begin
  select p.user_id into v_uid
  from public.christmas_participants p
  join public.christmas_exchanges e on e.id = p.exchange_id
  where e.slug = 'prueba-2026' and p.role_key = p_role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, false);
  perform set_config('role', 'authenticated', false);
end $$;

create function pg_temp.ex() returns uuid language sql as $$
  select id from public.christmas_exchanges where slug = 'prueba-2026'
$$;

select pg_temp.as_user('martin');
select public.christmas_propose_configuration(pg_temp.ex(),
  date_trunc('minute', now()) + interval '5 days', 200, null, null, 'Cena en casa y regalos bajo el árbol');
select public.christmas_save_wish(pg_temp.ex(), null, jsonb_build_object('title', 'Bufanda de lana', 'reason', 'Para las mañanas frías', 'approx_price', '120'));
select public.christmas_save_wish(pg_temp.ex(), null, jsonb_build_object('title', 'Libro de poesía', 'reason', 'Para leer juntos'));
select public.christmas_save_wish(pg_temp.ex(), null, jsonb_build_object('title', 'Taza artesanal', 'reason', 'Para el café de los domingos'));
reset role;

select pg_temp.as_user('alison');
select public.christmas_confirm_configuration(pg_temp.ex(), 1);
select public.christmas_save_wish(pg_temp.ex(), null, jsonb_build_object('title', 'Perfume de vainilla', 'reason', 'Me recuerda a casa'));
select public.christmas_save_wish(pg_temp.ex(), null, jsonb_build_object('title', 'Cuaderno de acuarela', 'reason', 'Quiero volver a pintar'));
select public.christmas_save_wish(pg_temp.ex(), null, jsonb_build_object('title', 'Planta para el balcón', 'reason', 'Algo verde que cuidar'));
select public.christmas_seal_letter(pg_temp.ex());
reset role;

select pg_temp.as_user('martin');
select public.christmas_seal_letter(pg_temp.ex());
reset role;

select pg_temp.as_user('alison');
select public.christmas_confirm_selection(pg_temp.ex(),
  (select w.id from public.christmas_wishes w join public.christmas_participants p on p.id = w.owner_participant_id
    where p.role_key = 'martin' and p.exchange_id = pg_temp.ex() and w.title = 'Libro de poesía'));
reset role;

select slug, letters_revealed_at is not null as revealed, config_confirmed_at is not null as agreed
from public.christmas_exchanges where slug = 'prueba-2026';

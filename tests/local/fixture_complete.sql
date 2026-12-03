-- =====================================================================
-- Fixture LOCAL (solo entorno de pruebas local). Se aplica después de
-- fixture_phase3.sql y lleva la edición 'prueba-2026' por todas las
-- etapas restantes mediante las RPC reales:
--   :stage = 'preparation' → Martin elige, pistas, predicción y detalle
--   :stage = 'completed'   → además, celebración confirmada por ambos y
--                            recuerdos escritos
-- Uso: psql ... -v stage=completed -f tests/local/fixture_complete.sql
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

create function pg_temp.wish(p_owner text, p_title text) returns uuid language sql as $$
  select w.id from public.christmas_wishes w
  join public.christmas_participants p on p.id = w.owner_participant_id
  where p.role_key = p_owner and p.exchange_id = pg_temp.ex() and w.title = p_title
$$;

select pg_temp.as_user('martin');
select public.christmas_confirm_selection(pg_temp.ex(), pg_temp.wish('alison', 'Perfume de vainilla'));
select public.christmas_save_clue(pg_temp.ex(), 'song', '{"song_title":"Vainilla y canela","song_artist":"Un trío de jazz","link_url":"https://open.spotify.com/track/ejemplo","comment":"Escúchala con los ojos cerrados"}');
select public.christmas_publish_clue(pg_temp.ex(), 'song', null);
select public.christmas_save_clue(pg_temp.ex(), 'riddle', '{"riddle_text":"Se guarda en un frasco y viaja en el aire."}');
select public.christmas_publish_clue(pg_temp.ex(), 'riddle', now() + interval '2 days');
select public.christmas_set_secret_detail(pg_temp.ex(), true, 'Una carta escrita a mano');
select public.christmas_save_prediction(pg_temp.ex(), pg_temp.wish('martin', 'Libro de poesía'), 'Lo mencioné en octubre');
reset role;

select pg_temp.as_user('alison');
select public.christmas_save_clue(pg_temp.ex(), 'riddle', '{"riddle_text":"Tiene hojas pero no es árbol.","comment":"Fácil, ¿no?"}');
select public.christmas_publish_clue(pg_temp.ex(), 'riddle', null);
reset role;

\if :{?stage}
\else
  \set stage preparation
\endif
select :'stage' = 'completed' as do_complete \gset
\if :do_complete
  update public.christmas_exchanges set celebration_at = now() - interval '1 minute' where slug = 'prueba-2026';
  select pg_temp.as_user('martin');
  select public.christmas_confirm_celebration(pg_temp.ex());
  reset role;
  select pg_temp.as_user('alison');
  select public.christmas_confirm_celebration(pg_temp.ex());
  select public.christmas_save_memory(pg_temp.ex(), 'Una Navidad pequeña y nuestra. Gracias por cada pista.', null);
  reset role;
  select pg_temp.as_user('martin');
  select public.christmas_save_memory(pg_temp.ex(), 'La espera también fue parte del regalo.', null);
  reset role;
\endif

select slug, completed_at is not null as completed from public.christmas_exchanges where slug = 'prueba-2026';

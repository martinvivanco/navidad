-- =====================================================================
-- SOLO LOCAL (requiere supabase_mock.sql). Prueba las políticas reales de
-- storage.objects con filas reales, en presencia de políticas permisivas
-- de "otra aplicación" que permiten leer, subir y borrar cualquier cosa.
-- =====================================================================
begin;

create function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FALLO: %', p_msg; end if; raise notice 'OK  %', p_msg; end $$;
create function pg_temp.login(p_who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case p_who
    when 'martin' then '{"sub":"11111111-1111-4111-8111-111111111111"}'
    when 'alison' then '{"sub":"22222222-2222-4222-8222-222222222222"}'
    else '{"sub":"33333333-3333-4333-8333-333333333333"}' end, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.try_insert(p_bucket text, p_name text) returns boolean language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name) values (p_bucket, p_name);
  return true;
exception when insufficient_privilege then return false;
end $$;

insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333');
insert into public.christmas_exchanges (id, slug, title, edition_label)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'test-storage', 'T', 'T');
insert into public.christmas_participants (id, exchange_id, user_id, role_key, display_name, greeting) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '11111111-1111-4111-8111-111111111111', 'martin', 'M', 'G'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '22222222-2222-4222-8222-222222222222', 'alison', 'A', 'G');
insert into storage.objects (bucket_id, name) values
  ('otra-app', 'archivo-de-otra-app.png'),
  ('christmas-private', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/shared/characters/polar.webp');

select pg_temp.login('martin');
select pg_temp.check(pg_temp.try_insert('christmas-private',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef12.webp'),
  'Martin sube a su carpeta');
select pg_temp.check(not pg_temp.try_insert('christmas-private',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2/wishes/abcdef12.webp'),
  'Martin NO sube a la carpeta de Alison pese a la política amplia ajena');
select pg_temp.check(not pg_temp.try_insert('christmas-private', 'cualquier/cosa.webp'),
  'rutas arbitrarias rechazadas en el bucket privado');
select pg_temp.check(pg_temp.try_insert('otra-app', 'nuevo.png'),
  'la otra aplicación sigue funcionando igual (subida en su bucket)');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'otra-app') = 2,
  'la otra aplicación sigue leyendo su bucket');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'christmas-private') = 2,
  'Martin ve su imagen y los personajes compartidos');
reset role;

select pg_temp.login('alison');
select pg_temp.check(
  (select count(*) from storage.objects where bucket_id = 'christmas-private') = 1,
  'Alison solo ve los personajes: la imagen de Martin está oculta pese a la política ajena');
delete from storage.objects
 where name = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef12.webp';
update storage.objects set name = 'robado.webp' where bucket_id = 'christmas-private';
reset role;
select pg_temp.check(
  (select count(*) from storage.objects where bucket_id = 'christmas-private') = 2,
  'Alison no pudo borrar ni renombrar archivos de Martin');

select pg_temp.login('intruso');
select pg_temp.check(
  (select count(*) from storage.objects where bucket_id = 'christmas-private') = 0,
  'el intruso no ve nada del bucket privado');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'otra-app') = 2,
  'el intruso conserva el acceso que le da la otra aplicación a SU bucket');
reset role;

set local role anon;
select pg_temp.check((select count(*) from storage.objects) = 0, 'anon no ve nada y la consulta no falla');
reset role;

do $$ begin raise notice '=== STORAGE: TODAS LAS PRUEBAS PASARON ==='; end $$;
rollback;

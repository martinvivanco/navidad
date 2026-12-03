-- =====================================================================
-- PRUEBAS DE SEGURIDAD Y REGLAS DE NEGOCIO
-- El arte de desear · Weihnachten 2026
-- ---------------------------------------------------------------------
-- Ejecutable en el SQL Editor de Supabase o en un Postgres local.
-- Todo ocurre dentro de una transacción que termina en ROLLBACK:
-- crea usuarios, intercambio y datos de prueba temporales y no deja
-- ningún rastro. No toca el intercambio real 'weihnachten-2026'.
--
-- Cada comprobación imprime "OK  ..." como NOTICE. Cualquier fallo aborta
-- con "FALLO: ...".
--
-- Nota: si otra aplicación del proyecto tiene un trigger sobre auth.users
-- que exige metadatos concretos, la creación de usuarios de prueba puede
-- fallar; en ese caso ejecútalas en un proyecto de pruebas.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Utilidades de prueba (temporales)
-- ---------------------------------------------------------------------
-- Cuenta las comprobaciones superadas (variable de sesión, se revierte con el ROLLBACK).
create function pg_temp.passed() returns void
language plpgsql as $$
begin
  perform set_config('christmas_test.passed',
    (coalesce(nullif(current_setting('christmas_test.passed', true), ''), '0')::int + 1)::text, false);
end $$;

create function pg_temp.check(p_ok boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FALLO: %', p_msg; end if;
  perform pg_temp.passed();
  raise notice 'OK  %', p_msg;
end $$;

create function pg_temp.expect_error(p_sql text, p_expected text, p_msg text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm like '%' || p_expected || '%' then
      perform pg_temp.passed();
      raise notice 'OK  % [%]', p_msg, sqlerrm;
      return;
    end if;
    raise exception 'FALLO: % (error inesperado: %)', p_msg, sqlerrm;
  end;
  raise exception 'FALLO: % (no se produjo el error esperado "%")', p_msg, p_expected;
end $$;

-- Cambia la identidad simulada: 'martin', 'alison', 'intruso' o 'anon'.
create function pg_temp.login(p_who text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case p_who
    when 'martin'  then '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}'
    when 'alison'  then '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}'
    when 'intruso' then '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}'
    else '{"role":"anon"}' end, true);
  perform set_config('role', case when p_who = 'anon' then 'anon' else 'authenticated' end, true);
end $$;

-- Constantes de prueba
--   intercambio  eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee
--   part. Martin aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1
--   part. Alison aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'martin.test@example.invalid', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'alison.test@example.invalid', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'intruso.test@example.invalid', 'authenticated', 'authenticated');

insert into public.christmas_exchanges (id, slug, title, edition_label)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'test-security-suite', 'Prueba', 'Prueba');
insert into public.christmas_exchange_pulse (exchange_id) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');

insert into public.christmas_participants (id, exchange_id, user_id, role_key, display_name, greeting) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
   '11111111-1111-4111-8111-111111111111', 'martin', 'Martin', 'Willkommen, Martin'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
   '22222222-2222-4222-8222-222222222222', 'alison', 'Alison', 'Willkommen, meine Liebe');

-- =====================================================================
-- 1. ACCESO: anónimos e intrusos
-- =====================================================================
select pg_temp.login('anon');
select pg_temp.expect_error($$select public.christmas_get_state('test-security-suite')$$,
  'permission denied', 'anon no puede ejecutar RPC');
select pg_temp.expect_error($$select count(*) from public.christmas_wishes$$,
  'permission denied', 'anon no puede leer tablas');
reset role;

select pg_temp.login('intruso');
select pg_temp.check(
  (public.christmas_get_state('test-security-suite') ->> 'authorized')::boolean = false,
  'un usuario autenticado ajeno recibe authorized=false');
select pg_temp.check(
  public.christmas_get_state('test-security-suite') = public.christmas_get_state('slug-inexistente'),
  'la respuesta al intruso no distingue si el intercambio existe');
select pg_temp.check((select count(*) from public.christmas_exchanges) = 0, 'el intruso no ve intercambios');
select pg_temp.check((select count(*) from public.christmas_participants) = 0, 'el intruso no ve participantes');
select pg_temp.expect_error(
  $$select public.christmas_propose_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', now() + interval '10 days', 200)$$,
  'christmas:not_participant', 'el intruso no puede proponer configuración');
select pg_temp.expect_error(
  $$select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null, '{"title":"x"}')$$,
  'christmas:not_participant', 'el intruso no puede escribir deseos');
reset role;

-- =====================================================================
-- 2. ESCRITURAS DIRECTAS BLOQUEADAS
-- =====================================================================
select pg_temp.login('martin');
select pg_temp.expect_error(
  $$insert into public.christmas_wishes (exchange_id, owner_participant_id, position, title)
    values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, 'x')$$,
  'permission denied', 'INSERT directo en deseos bloqueado');
select pg_temp.expect_error(
  $$update public.christmas_exchanges set completed_at = now()$$,
  'permission denied', 'UPDATE directo de estado crítico bloqueado');
select pg_temp.expect_error(
  $$update public.christmas_letters set sealed_at = null$$,
  'permission denied', 'no se puede desellar por UPDATE directo');
select pg_temp.expect_error(
  $$delete from public.christmas_selections$$,
  'permission denied', 'DELETE directo bloqueado');
select pg_temp.expect_error(
  $$select user_id from public.christmas_participants$$,
  'permission denied', 'la columna user_id no es legible');
select pg_temp.check(
  (select count(*) from public.christmas_participants) = 2, 'Martin ve ambos perfiles (sin user_id)');
select pg_temp.expect_error(
  $$select christmas_private.fail('x')$$,
  'permission denied', 'las funciones internas no son invocables');
reset role;

-- =====================================================================
-- 2b. CONTRASEÑA TEMPORAL (alta sin correo)
-- =====================================================================
update public.christmas_participants set password_change_required = true
 where id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');

select pg_temp.login('martin');
select public.christmas_acknowledge_password_change('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
select pg_temp.check(
  not (public.christmas_get_state('test-security-suite') #>> '{me,password_change_required}')::boolean,
  'Martin confirma su cambio de contraseña temporal');
reset role;
select pg_temp.check(
  (select password_change_required from public.christmas_participants
   where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'),
  'la confirmación de Martin no afecta a la marca de Alison');

select pg_temp.login('alison');
select pg_temp.check(
  (public.christmas_get_state('test-security-suite') #>> '{me,password_change_required}')::boolean,
  'Alison ve que debe cambiar su contraseña temporal');
select public.christmas_acknowledge_password_change('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
reset role;

select pg_temp.login('intruso');
select pg_temp.expect_error(
  $$select public.christmas_acknowledge_password_change('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:not_participant', 'el intruso no puede tocar marcas de contraseña');
reset role;

-- =====================================================================
-- 3. CONFIGURACIÓN CON ACUERDO MUTUO
-- =====================================================================
select pg_temp.login('martin');
select pg_temp.expect_error(
  $$select public.christmas_seal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:config_not_confirmed', 'no se puede sellar sin configuración acordada');
select pg_temp.expect_error(
  $$select public.christmas_propose_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', now() - interval '1 day', 200)$$,
  'christmas:invalid_celebration_at', 'fecha de celebración en el pasado rechazada');
select pg_temp.expect_error(
  $$select public.christmas_propose_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', now() + interval '10 days', -5)$$,
  'christmas:invalid_budget', 'presupuesto negativo rechazado');
select public.christmas_propose_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  now() + interval '20 days', 250, null, null, 'Intercambio de prueba');
select pg_temp.check(
  (public.christmas_get_state('test-security-suite') #>> '{progress,martin,config_confirmed}')::boolean
  and not (public.christmas_get_state('test-security-suite') #>> '{progress,alison,config_confirmed}')::boolean
  and public.christmas_get_state('test-security-suite') #>> '{config,confirmed_at}' is null,
  'quien propone queda confirmado; falta la pareja');
reset role;

select pg_temp.login('alison');
select pg_temp.expect_error(
  $$select public.christmas_confirm_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 99)$$,
  'christmas:config_version_mismatch', 'no se puede confirmar una versión obsoleta');
-- Alison sugiere una modificación: invalida la confirmación de Martin.
select public.christmas_propose_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  now() + interval '21 days', 300, null, null, 'Contrapropuesta');
select pg_temp.check(
  not (public.christmas_get_state('test-security-suite') #>> '{progress,martin,config_confirmed}')::boolean,
  'una contrapropuesta invalida las confirmaciones previas');
reset role;

select pg_temp.login('martin');
select public.christmas_confirm_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  (public.christmas_get_state('test-security-suite') #>> '{config,version}')::int);
select pg_temp.check(
  public.christmas_get_state('test-security-suite') #>> '{config,confirmed_at}' is not null
  and public.christmas_get_state('test-security-suite') ->> 'stage' = 'wishes',
  'configuración confirmada por ambos: etapa de deseos');
reset role;

-- =====================================================================
-- 4. DESEOS Y SELLADO
-- =====================================================================
select pg_temp.login('martin');
select pg_temp.expect_error(
  $$select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null,
      '{"title":"Libro","reason":"x","reference_url":"javascript:alert(1)"}')$$,
  'christmas:invalid_url', 'enlace javascript: rechazado');
select pg_temp.expect_error(
  $$select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null,
      '{"title":"Libro","reason":"x","reference_url":"http://inseguro.example"}')$$,
  'christmas:invalid_url', 'enlace http (sin TLS) rechazado');
select pg_temp.expect_error(
  $$select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null,
      '{"title":"Libro","image_path":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2/wishes/abcdef12.webp"}')$$,
  'christmas:invalid_image_path', 'no se puede referenciar una imagen de la carpeta de la pareja');

select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null,
  '{"title":"Libro de M","reason":"Para tardes tranquilas","reference_url":"https://libro.example/x","approx_price":"80.50"}');
select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null,
  '{"title":"Disco de M","reason":"Porque sí","image_path":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef12.webp"}');
select pg_temp.expect_error(
  $$select public.christmas_seal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:letter_incomplete', 'no se puede sellar con dos deseos');
-- Borrador incompleto (sin explicación) y por encima del presupuesto (300).
select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null,
  '{"title":"Viaje de M","approx_price":"999"}');
select pg_temp.expect_error(
  $$select public.christmas_seal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:letter_incomplete', 'no se puede sellar con un borrador sin explicación');
select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  (select id from public.christmas_wishes where title = 'Viaje de M'),
  '{"title":"Viaje de M","reason":"Para descubrir juntos","approx_price":"999"}');
select pg_temp.expect_error(
  $$select public.christmas_seal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:price_over_budget', 'no se puede sellar con un precio sobre el presupuesto');
select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  (select id from public.christmas_wishes where title = 'Viaje de M'),
  '{"title":"Viaje de M","reason":"Para descubrir juntos","approx_price":"290"}');
select pg_temp.expect_error(
  $$select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null, '{"title":"Cuarto"}')$$,
  'christmas:wish_limit_reached', 'no se permite un cuarto deseo');
select public.christmas_reorder_wishes('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  array(select id from public.christmas_wishes order by position desc));
select pg_temp.check(
  (select title from public.christmas_wishes where position = 1) = 'Viaje de M',
  'reordenamiento visual aplicado');

-- Storage antes del sellado: Martin puede subir y leer en su carpeta.
select pg_temp.check(christmas_private.storage_can_insert(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef99.webp'),
  'Storage: Martin puede subir imágenes de deseos a su carpeta');
select pg_temp.check(not christmas_private.storage_can_insert(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2/wishes/abcdef99.webp'),
  'Storage: Martin no puede subir a la carpeta de Alison');
select pg_temp.check(not christmas_private.storage_can_insert(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/../x.webp'),
  'Storage: rutas con segmentos extraños rechazadas');
select pg_temp.check(not christmas_private.storage_can_insert(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/clues/abcdef99.webp'),
  'Storage: no se pueden subir pistas antes de elegir');

select public.christmas_seal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
select pg_temp.expect_error(
  $$select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      (select id from public.christmas_wishes where title = 'Libro de M'), '{"title":"Cambiado","reason":"x"}')$$,
  'christmas:letter_sealed', 'no se puede editar un deseo sellado');
select pg_temp.expect_error(
  $$select public.christmas_delete_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      (select id from public.christmas_wishes where title = 'Libro de M'))$$,
  'christmas:letter_sealed', 'no se puede borrar un deseo sellado');
select pg_temp.check(not christmas_private.storage_can_delete(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef12.webp'),
  'Storage: la imagen de una carta sellada no se puede borrar');
select pg_temp.expect_error(
  $$select public.christmas_propose_configuration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', now() + interval '21 days', 500)$$,
  'christmas:config_fields_locked', 'el presupuesto no cambia tras sellar una carta');
reset role;

-- =====================================================================
-- 5. PRIVACIDAD ANTES DEL DOBLE SELLADO
-- =====================================================================
select pg_temp.login('alison');
select pg_temp.check(
  (select count(*) from public.christmas_wishes
   where owner_participant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') = 0,
  'Alison NO ve los deseos sellados de Martin antes de sellar la suya');
select pg_temp.check(not christmas_private.storage_can_read(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef12.webp'),
  'Storage: Alison NO puede leer la imagen de un deseo de Martin antes del doble sellado');
select pg_temp.check(
  public.christmas_get_state('test-security-suite') #>> '{progress,martin,letter_sealed_at}' is not null
  and public.christmas_get_state('test-security-suite') #>> '{progress,martin,wishes_saved}' is null,
  'Alison sabe que la carta de Martin está sellada, sin datos de su contenido');
select pg_temp.expect_error(
  $$select public.christmas_confirm_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      (select id from public.christmas_wishes limit 1))$$,
  'christmas:letters_not_revealed', 'no se puede elegir antes de la revelación');
reset role;

-- Martin puede deshacer el sellado mientras Alison no haya sellado.
select pg_temp.login('martin');
select public.christmas_unseal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
select public.christmas_seal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
reset role;

select pg_temp.login('alison');
select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null, '{"title":"A1","reason":"r1"}');
select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null, '{"title":"A2","reason":"r2"}');
select public.christmas_save_wish('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', null, '{"title":"A3","reason":"r3"}');
select pg_temp.check(
  (public.christmas_seal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') ->> 'revealed')::boolean,
  'el segundo sellado activa la revelación');
select pg_temp.check(
  (select count(*) from public.christmas_wishes) = 6,
  'tras el doble sellado Alison ve los seis deseos');
select pg_temp.check(christmas_private.storage_can_read(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef12.webp'),
  'Storage: tras la revelación Alison puede ver la imagen del deseo de Martin');
select pg_temp.check(not christmas_private.storage_can_read(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/noreferenciada.webp'),
  'Storage: una imagen no referenciada de Martin sigue siendo privada');
reset role;

select pg_temp.login('martin');
select pg_temp.expect_error(
  $$select public.christmas_unseal_letter('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:letters_revealed', 'no se puede desellar tras la revelación');
reset role;

-- =====================================================================
-- 6. ELECCIÓN SECRETA
-- =====================================================================
select pg_temp.login('alison');
select pg_temp.expect_error(
  $$select public.christmas_confirm_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      (select id from public.christmas_wishes where title = 'A1'))$$,
  'christmas:cannot_choose_own_wish', 'no se puede elegir un deseo propio');
select pg_temp.expect_error(
  $$select public.christmas_confirm_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', gen_random_uuid())$$,
  'christmas:wish_not_found', 'no se puede elegir un deseo inexistente');
select public.christmas_confirm_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  (select id from public.christmas_wishes where title = 'Libro de M'));
select pg_temp.expect_error(
  $$select public.christmas_confirm_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      (select id from public.christmas_wishes where title = 'Disco de M'))$$,
  'christmas:selection_already_confirmed', 'una elección confirmada no se cambia sin reapertura');
reset role;

select pg_temp.login('martin');
select pg_temp.check((select count(*) from public.christmas_selections) = 0,
  'Martin NO puede consultar la elección de Alison');
select pg_temp.check(
  public.christmas_get_state('test-security-suite') #>> '{progress,alison,selection_status}' = 'confirmed',
  'Martin solo sabe que Alison ya eligió');
select pg_temp.check(
  position((select id::text from public.christmas_wishes where title = 'Libro de M')
           in public.christmas_get_state('test-security-suite')::text) = 0,
  'el estado compartido no contiene el identificador del deseo elegido');
reset role;

-- Reapertura por problema de disponibilidad.
select pg_temp.login('alison');
select public.christmas_reopen_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'Agotado');
reset role;
select pg_temp.login('martin');
select pg_temp.check(
  public.christmas_get_state('test-security-suite') #>> '{progress,alison,selection_status}' = 'reopened'
  and (select count(*) from public.christmas_selections) = 0,
  'la reapertura no revela ni el deseo anterior ni el nuevo');
reset role;
select pg_temp.login('alison');
select public.christmas_confirm_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  (select id from public.christmas_wishes where title = 'Disco de M'));
reset role;

-- =====================================================================
-- 7. PISTAS PROGRAMADAS
-- =====================================================================
select pg_temp.login('martin');
select pg_temp.expect_error(
  $$select public.christmas_save_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'riddle', '{"riddle_text":"x"}')$$,
  'christmas:selection_required', 'no hay pistas sin elección confirmada');
select public.christmas_confirm_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  (select id from public.christmas_wishes where title = 'A2'));
select pg_temp.expect_error(
  $$select public.christmas_save_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'poem', '{}')$$,
  'christmas:invalid_clue_kind', 'solo existen tres tipos de pista');
select public.christmas_save_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'riddle',
  '{"riddle_text":"Tiene agujas pero no cose"}');
select pg_temp.expect_error(
  $$select public.christmas_publish_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'song')$$,
  'christmas:clue_not_found', 'no se publica una pista inexistente');
select public.christmas_save_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'song', '{"song_title":"Solo título"}');
select pg_temp.expect_error(
  $$select public.christmas_publish_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'song')$$,
  'christmas:clue_incomplete', 'una pista incompleta no se publica');
select public.christmas_publish_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'riddle', now() + interval '2 days');
reset role;

select pg_temp.login('alison');
select pg_temp.check(
  (select count(*) from public.christmas_clues) = 0,
  'Alison NO ve pistas en borrador ni programadas');
select pg_temp.check(
  (public.christmas_get_state('test-security-suite') #>> '{progress,martin,clues_released}')::int = 0
  and public.christmas_get_state('test-security-suite') #>> '{progress,martin,clues_scheduled}' is null,
  'el estado no revela que hay pistas programadas');
reset role;

-- Simula que llega la fecha de desbloqueo (hora del servidor).
update public.christmas_clues set release_at = now() - interval '1 second'
 where author_participant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and kind = 'riddle';

select pg_temp.login('alison');
select pg_temp.check(
  (select count(*) from public.christmas_clues where kind = 'riddle') = 1
  and (select count(*) from public.christmas_clues where kind = 'song') = 0,
  'al llegar la fecha la pista se desbloquea; el borrador sigue oculto');
reset role;

select pg_temp.login('martin');
select pg_temp.expect_error(
  $$select public.christmas_save_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'riddle', '{"riddle_text":"otra"}')$$,
  'christmas:clue_already_released', 'una pista revelada no se edita');
select pg_temp.expect_error(
  $$select public.christmas_delete_clue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'riddle')$$,
  'christmas:clue_not_deletable', 'una pista revelada no se borra');
reset role;

-- =====================================================================
-- 8. PREDICCIONES Y DETALLE PRIVADO
-- =====================================================================
select pg_temp.login('alison');
select pg_temp.expect_error(
  $$select public.christmas_save_prediction('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      (select id from public.christmas_wishes where title = 'Libro de M'))$$,
  'christmas:invalid_prediction', 'solo se predice entre los deseos propios');
select public.christmas_save_prediction('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  (select id from public.christmas_wishes where title = 'A2'), 'Intuición');
select public.christmas_set_secret_detail('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', true, 'Carta escrita a mano');
reset role;

select pg_temp.login('martin');
select pg_temp.check((select count(*) from public.christmas_predictions) = 0,
  'Martin NO ve la predicción de Alison antes de completar');
select pg_temp.check((select count(*) from public.christmas_secret_details) = 0,
  'Martin NO ve el detalle secreto de Alison');
reset role;

-- =====================================================================
-- 9. CELEBRACIÓN BILATERAL Y RECUERDO
-- =====================================================================
select pg_temp.login('martin');
select pg_temp.expect_error(
  $$select public.christmas_confirm_celebration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:celebration_not_open', 'no se confirma la celebración antes de la fecha');
reset role;

update public.christmas_exchanges set celebration_at = now() - interval '1 minute'
 where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

select pg_temp.login('martin');
select pg_temp.check(
  not (public.christmas_confirm_celebration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') ->> 'completed')::boolean,
  'una sola confirmación no completa el intercambio');
select pg_temp.check((select count(*) from public.christmas_selections) = 1,
  'con una sola confirmación las elecciones siguen ocultas');
reset role;

select pg_temp.login('alison');
select pg_temp.check(
  (public.christmas_confirm_celebration('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') ->> 'completed')::boolean,
  'la segunda confirmación completa el intercambio');
select pg_temp.check((select count(*) from public.christmas_selections) = 2,
  'tras completar se revelan ambas elecciones');
select pg_temp.expect_error(
  $$select reopen_reason from public.christmas_selections$$,
  'permission denied', 'el motivo de una reapertura sigue siendo privado tras completar (migración 07)');
select pg_temp.check((select count(*) from public.christmas_predictions) = 1,
  'tras completar se revelan las predicciones');
select pg_temp.check((select count(*) from public.christmas_secret_details) = 1,
  'el detalle secreto sigue siendo solo del autor');
select pg_temp.expect_error(
  $$select public.christmas_reopen_selection('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')$$,
  'christmas:exchange_completed', 'operaciones ordinarias bloqueadas tras completar');
select public.christmas_save_memory('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'Una noche preciosa', null);
select pg_temp.check(public.christmas_get_state('test-security-suite') ->> 'stage' = 'memories',
  'la experiencia pasa a modo recuerdo');
reset role;

select pg_temp.login('intruso');
select pg_temp.check(
  (select count(*) from public.christmas_selections) + (select count(*) from public.christmas_wishes)
  + (select count(*) from public.christmas_memories) = 0,
  'el intruso sigue sin ver nada tras completar');
select pg_temp.check(not christmas_private.storage_can_read(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/wishes/abcdef12.webp'),
  'Storage: el intruso no lee imágenes');
reset role;

do $$ begin raise notice '=== TODAS LAS PRUEBAS PASARON ==='; end $$;

-- Resumen visible en el SQL Editor (que no muestra los NOTICE).
-- Si alguna comprobación falla, el script se detiene antes con «FALLO: …».
select '✅ TODAS LAS PRUEBAS PASARON' as resultado,
       current_setting('christmas_test.passed')::int as comprobaciones_superadas,
       'Todo se revierte a continuación (ROLLBACK): no queda ningún dato de prueba' as nota;

rollback;

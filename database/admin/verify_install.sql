-- =====================================================================
-- VERIFICAR LA INSTALACIÓN (solo lectura)
-- ---------------------------------------------------------------------
-- Devuelve una fila por comprobación con su resultado (ok = true/false).
-- Todas deben salir en true. No modifica nada.
-- =====================================================================

with
tables as (
  select unnest(array[
    'christmas_exchanges', 'christmas_participants', 'christmas_configuration_confirmations',
    'christmas_letters', 'christmas_wishes', 'christmas_selections', 'christmas_clues',
    'christmas_predictions', 'christmas_secret_details', 'christmas_completion_confirmations',
    'christmas_memories', 'christmas_exchange_pulse']) as name
),
rels as (
  select t.name, c.oid, c.relrowsecurity
  from tables t
  left join pg_class c on c.relname = t.name and c.relnamespace = 'public'::regnamespace
),
fns as (
  select p.oid, p.proname, p.prosecdef, p.proconfig
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname like 'christmas\_%'
),
checks(orden, comprobacion, ok, detalle) as (
  select 1, 'Existen las 12 tablas christmas_*',
         count(oid) = 12, count(oid) || ' de 12'
  from rels
  union all
  select 2, 'RLS activado en todas las tablas',
         bool_and(coalesce(relrowsecurity, false)),
         coalesce(string_agg(name, ', ') filter (where not coalesce(relrowsecurity, false)), 'todas con RLS')
  from rels
  union all
  select 3, 'anon no tiene ningún privilegio sobre las tablas',
         not bool_or(has_table_privilege('anon', oid, 'SELECT,INSERT,UPDATE,DELETE')),
         coalesce(string_agg(name, ', ') filter (where has_table_privilege('anon', oid, 'SELECT,INSERT,UPDATE,DELETE')), 'ninguno')
  from rels where oid is not null
  union all
  select 4, 'authenticated no puede escribir directamente en ninguna tabla',
         not bool_or(has_table_privilege('authenticated', oid, 'INSERT,UPDATE,DELETE,TRUNCATE')),
         coalesce(string_agg(name, ', ') filter (where has_table_privilege('authenticated', oid, 'INSERT,UPDATE,DELETE,TRUNCATE')), 'solo lectura')
  from rels where oid is not null
  union all
  select 5, 'La columna participants.user_id no es legible por la API',
         not has_column_privilege('authenticated', 'public.christmas_participants', 'user_id', 'SELECT'),
         'user_id oculto'
  union all
  select 6, 'Funciones RPC: todas SECURITY DEFINER con search_path fijo',
         bool_and(prosecdef and proconfig is not null and array_to_string(proconfig, ',') like '%search_path=%'),
         count(*) || ' funciones'
  from fns
  union all
  select 7, 'anon no puede ejecutar ninguna RPC',
         not bool_or(has_function_privilege('anon', oid, 'EXECUTE')),
         coalesce(string_agg(proname, ', ') filter (where has_function_privilege('anon', oid, 'EXECUTE')), 'ninguna')
  from fns
  union all
  select 8, 'authenticated puede ejecutar todas las RPC',
         bool_and(has_function_privilege('authenticated', oid, 'EXECUTE')),
         count(*) || ' funciones'
  from fns
  union all
  select 9, 'El esquema christmas_private NO está expuesto por la API',
         not exists (
           select 1 from pg_roles r, unnest(coalesce(r.rolconfig, '{}')) cfg
           where r.rolname = 'authenticator' and cfg like 'pgrst.db_schemas=%' and cfg like '%christmas_private%'),
         'Settings → API → Exposed schemas no debe incluirlo'
  union all
  select 10, 'Bucket christmas-private: privado, 5 MB, solo imágenes',
         exists (select 1 from storage.buckets b
                 where b.id = 'christmas-private' and not b.public and b.file_size_limit = 5242880
                   and b.allowed_mime_types @> array['image/webp', 'image/jpeg', 'image/png']
                   and cardinality(b.allowed_mime_types) = 3),
         coalesce((select format('public=%s, límite=%s, tipos=%s', public, file_size_limit, allowed_mime_types)
                   from storage.buckets where id = 'christmas-private'), 'no existe')
  union all
  select 11, 'Storage: 3 políticas permisivas y 4 restrictivas propias',
         count(*) filter (where permissive = 'PERMISSIVE') = 3 and count(*) filter (where permissive = 'RESTRICTIVE') = 4,
         string_agg(policyname || ' (' || lower(permissive) || ')', ', ')
  from pg_policies
  where schemaname = 'storage' and tablename = 'objects' and policyname like 'christmas%'
  union all
  select 12, 'Realtime publica solo el pulso (ninguna tabla con secretos)',
         exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'christmas_exchange_pulse')
         and not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public'
                   and tablename like 'christmas\_%' and tablename <> 'christmas_exchange_pulse'),
         coalesce((select string_agg(tablename, ', ') from pg_publication_tables
                   where pubname = 'supabase_realtime' and tablename like 'christmas\_%'), 'ninguna')
  union all
  select 13, 'Existe la edición weihnachten-2026 sin configuración aún',
         exists (select 1 from public.christmas_exchanges where slug = 'weihnachten-2026'),
         coalesce((select format('exchange_id=%s · versión de configuración=%s', id, config_version)
                   from public.christmas_exchanges where slug = 'weihnachten-2026'), 'no existe')
  union all
  select 14, 'Ningún objeto christmas_* fuera de lo esperado en public',
         (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace
            and c.relkind in ('r', 'v', 'm') and c.relname like 'christmas\_%') = 12,
         'solo las 12 tablas'
  union all
  select 15, 'El motivo de reapertura de una elección solo lo conoce su autor (Fase 3)',
         not has_column_privilege('authenticated', 'public.christmas_selections', 'reopen_reason', 'SELECT')
         and has_column_privilege('authenticated', 'public.christmas_selections', 'wish_id', 'SELECT'),
         'reopen_reason no legible por la API · requiere la migración 07'
)
select orden, comprobacion, ok, detalle from checks order by orden;

-- Informativo: participantes registrados por edición.
select e.slug, p.role_key, p.display_name, p.password_change_required, u.email
from public.christmas_participants p
join public.christmas_exchanges e on e.id = p.exchange_id
join auth.users u on u.id = p.user_id
order by e.slug, p.role_key;

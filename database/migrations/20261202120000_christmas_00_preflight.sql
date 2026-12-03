-- =====================================================================
-- 00 · PREFLIGHT (solo lectura)
-- El arte de desear · Weihnachten 2026
-- ---------------------------------------------------------------------
-- Comprueba que el proyecto Supabase compartido no tenga ya objetos con
-- los nombres que crearán las migraciones siguientes. No modifica nada.
-- Si encuentra un conflicto, aborta con un mensaje claro y la transacción
-- de instalación completa se revierte.
-- =====================================================================

do $$
declare
  v_conflicts text;
begin
  -- Tablas, vistas, secuencias o tipos con prefijo christmas_ en public.
  select string_agg(format('public.%I (relkind=%s)', c.relname, c.relkind), ', ')
    into v_conflicts
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    and c.relname like 'christmas\_%';
  if v_conflicts is not null then
    raise exception 'PREFLIGHT: ya existen relaciones christmas_* en public: %', v_conflicts;
  end if;

  -- Funciones con prefijo christmas_ en public.
  select string_agg(format('public.%I', p.proname), ', ')
    into v_conflicts
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname like 'christmas\_%';
  if v_conflicts is not null then
    raise exception 'PREFLIGHT: ya existen funciones christmas_* en public: %', v_conflicts;
  end if;

  -- Esquema privado de ayudantes.
  if exists (select 1 from pg_namespace where nspname = 'christmas_private') then
    raise exception 'PREFLIGHT: el esquema christmas_private ya existe.';
  end if;

  -- Bucket de Storage.
  if to_regclass('storage.buckets') is null then
    raise exception 'PREFLIGHT: no se encontró storage.buckets. ¿Es un proyecto Supabase?';
  end if;
  if exists (select 1 from storage.buckets where id = 'christmas-private') then
    raise exception 'PREFLIGHT: el bucket christmas-private ya existe.';
  end if;

  -- Políticas de Storage con nuestro prefijo.
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname like 'christmas%'
  ) then
    raise exception 'PREFLIGHT: ya existen políticas christmas* en storage.objects.';
  end if;

  -- Dependencias de Supabase.
  if to_regprocedure('auth.uid()') is null then
    raise exception 'PREFLIGHT: no existe auth.uid().';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated')
     or not exists (select 1 from pg_roles where rolname = 'anon') then
    raise exception 'PREFLIGHT: faltan los roles anon/authenticated.';
  end if;

  raise notice 'PREFLIGHT OK: no hay conflictos de nombres.';
end $$;

-- Informativo: políticas permisivas de OTRAS aplicaciones sobre
-- storage.objects. No se modifican. La migración 05 añade políticas
-- RESTRICTIVAS que garantizan la privacidad del bucket christmas-private
-- aunque alguna de estas políticas sea muy amplia.
do $$
declare r record;
begin
  for r in
    select policyname, cmd, roles::text as roles
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and permissive = 'PERMISSIVE'
  loop
    raise notice 'Política existente en storage.objects (se conserva): % [% · %]', r.policyname, r.cmd, r.roles;
  end loop;
end $$;

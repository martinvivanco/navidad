-- =====================================================================
-- SIMULACIÓN MÍNIMA DE SUPABASE PARA PRUEBAS LOCALES
-- ---------------------------------------------------------------------
-- NO ejecutar en Supabase. Solo sirve para levantar un PostgreSQL local
-- que se comporte como Supabase en lo que afecta a estas migraciones:
--   * roles anon / authenticated / service_role
--   * auth.users y auth.uid() (lee request.jwt.claims igual que Supabase)
--   * storage.buckets / storage.objects con RLS
--   * privilegios por defecto que Supabase concede en el esquema public
--   * publicación supabase_realtime
--   * una política permisiva "de otra aplicación" sobre storage.objects,
--     para demostrar que la política restrictiva de este proyecto protege
--     el bucket aunque existan políticas amplias ajenas.
-- =====================================================================

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text unique,
  aud text,
  role text,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  encrypted_password text,
  updated_at timestamptz,
  created_at timestamptz default now()
);

create or replace function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Privilegios por defecto equivalentes a los de Supabase.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  owner_id text,
  metadata jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (bucket_id, name)
);
create or replace function storage.foldername(name text) returns text[]
language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end $$;

alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;

-- Bucket y política amplia de OTRA aplicación (simulada).
insert into storage.buckets (id, name, public) values ('otra-app', 'otra-app', false)
on conflict do nothing;
drop policy if exists "otra app: autenticados leen todo" on storage.objects;
create policy "otra app: autenticados leen todo" on storage.objects
  for select to authenticated using (true);
drop policy if exists "otra app: autenticados suben a cualquier bucket" on storage.objects;
create policy "otra app: autenticados suben a cualquier bucket" on storage.objects
  for insert to authenticated with check (true);
drop policy if exists "otra app: autenticados borran todo" on storage.objects;
create policy "otra app: autenticados borran todo" on storage.objects
  for delete to authenticated using (true);

do $$ begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

-- pgcrypto en el esquema extensions, como en Supabase.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Rol de PostgREST con los esquemas expuestos, como en Supabase.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit login;
  end if;
end $$;
alter role authenticator set pgrst.db_schemas = 'public, graphql_public';
grant anon, authenticated, service_role to authenticator;

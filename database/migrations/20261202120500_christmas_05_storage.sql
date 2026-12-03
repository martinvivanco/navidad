-- =====================================================================
-- 05 · STORAGE PRIVADO
-- ---------------------------------------------------------------------
-- Bucket privado con límite de 5 MB y solo imágenes WebP/JPEG/PNG.
--
-- Rutas:
--   {exchange_id}/{participant_id}/wishes/{uuid}.webp    imágenes de deseos
--   {exchange_id}/{participant_id}/clues/{uuid}.webp     pista visual
--   {exchange_id}/{participant_id}/memories/{uuid}.webp  foto del recuerdo
--   {exchange_id}/shared/characters/{nombre}.webp        Polar, Sapi, Copito
--
-- IMPORTANTE (proyecto compartido): en Postgres las políticas PERMISIVAS
-- se combinan con OR. Si otra aplicación tiene una política amplia sobre
-- storage.objects (p. ej. "authenticated puede leer todo"), también
-- abriría este bucket. Por eso, además de las políticas permisivas, se
-- añaden políticas RESTRICTIVAS (combinadas con AND) que solo afectan a
-- filas de este bucket: para cualquier otro bucket la condición es TRUE y
-- el comportamiento de las demás aplicaciones no cambia.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('christmas-private', 'christmas-private', false, 5242880,
        array['image/webp', 'image/jpeg', 'image/png']);

-- ---- Políticas permisivas (conceden acceso) -------------------------
create policy christmas_private_select on storage.objects
  for select to authenticated
  using (bucket_id = 'christmas-private' and christmas_private.storage_can_read(name));

create policy christmas_private_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'christmas-private' and christmas_private.storage_can_insert(name));

create policy christmas_private_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'christmas-private' and christmas_private.storage_can_delete(name));

-- ---- Políticas restrictivas (garantía ante políticas ajenas) --------
-- CASE garantiza que las funciones solo se evalúan para este bucket.
create policy christmas_guard_select on storage.objects
  as restrictive for select to public
  using (case when bucket_id = 'christmas-private'
              then christmas_private.storage_can_read(name) else true end);

create policy christmas_guard_insert on storage.objects
  as restrictive for insert to public
  with check (case when bucket_id = 'christmas-private'
                   then christmas_private.storage_can_insert(name) else true end);

-- Los archivos no se sobrescriben: cada subida usa un nombre nuevo.
create policy christmas_guard_update on storage.objects
  as restrictive for update to public
  using (bucket_id <> 'christmas-private')
  with check (bucket_id <> 'christmas-private');

create policy christmas_guard_delete on storage.objects
  as restrictive for delete to public
  using (case when bucket_id = 'christmas-private'
              then christmas_private.storage_can_delete(name) else true end);

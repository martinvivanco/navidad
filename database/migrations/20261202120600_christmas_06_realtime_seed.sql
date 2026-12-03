-- =====================================================================
-- 06 · REALTIME Y EDICIÓN 2026
-- =====================================================================

-- Realtime: solo se publica la tabla de pulso (un contador sin datos
-- privados). Las tablas con secretos NO se añaden a la publicación, de
-- modo que Realtime no puede filtrar información aunque fallara alguna
-- comprobación. Añadir una tabla a la publicación no afecta a otras apps.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'No existe la publicación supabase_realtime: la sincronización en vivo quedará desactivada (la app sigue funcionando recargando el estado).';
  elsif exists (select 1 from pg_publication where pubname = 'supabase_realtime' and puballtables) then
    raise notice 'supabase_realtime publica todas las tablas; no se modifica.';
  else
    alter publication supabase_realtime add table public.christmas_exchange_pulse;
  end if;
end $$;

-- Edición Weihnachten 2026. La configuración (fecha, presupuesto) queda
-- pendiente: la acordarán Martin y Alison desde la aplicación.
insert into public.christmas_exchanges (slug, title, edition_label)
values ('weihnachten-2026', 'El arte de desear', 'Weihnachten 2026');

insert into public.christmas_exchange_pulse (exchange_id)
select id from public.christmas_exchanges where slug = 'weihnachten-2026';

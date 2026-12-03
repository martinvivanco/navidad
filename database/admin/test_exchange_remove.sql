-- =====================================================================
-- EDICIÓN DE PRUEBA · ELIMINAR (limpieza final)
-- ---------------------------------------------------------------------
-- Ejecutar cuando la validación haya terminado. Elimina por completo la
-- edición 'prueba-2026': sus datos, sus participantes y la propia edición.
-- No toca la edición real ni las cuentas de Auth.
--
-- Orden recomendado:
--   1. Storage → christmas-private → borra la carpeta <exchange_id de prueba>
--      (el borrado directo en storage.objects por SQL no está permitido).
--   2. Ejecuta este script.
--   3. Authentication → Users → elimina las cuentas de prueba.
-- =====================================================================

do $$
declare
  v_exchange uuid;
begin
  select id into v_exchange from public.christmas_exchanges where slug = 'prueba-2026';
  if v_exchange is null then
    raise notice 'La edición prueba-2026 no existe: no hay nada que eliminar.';
    return;
  end if;

  delete from public.christmas_selections               where exchange_id = v_exchange;
  delete from public.christmas_predictions              where exchange_id = v_exchange;
  delete from public.christmas_clues                    where exchange_id = v_exchange;
  delete from public.christmas_secret_details           where exchange_id = v_exchange;
  delete from public.christmas_completion_confirmations where exchange_id = v_exchange;
  delete from public.christmas_memories                 where exchange_id = v_exchange;
  delete from public.christmas_letters                  where exchange_id = v_exchange;
  delete from public.christmas_configuration_confirmations where exchange_id = v_exchange;
  delete from public.christmas_wishes                   where exchange_id = v_exchange;
  update public.christmas_exchanges set proposed_by = null where id = v_exchange;
  delete from public.christmas_participants             where exchange_id = v_exchange;
  delete from public.christmas_exchange_pulse           where exchange_id = v_exchange;
  delete from public.christmas_exchanges                where id = v_exchange;

  raise notice 'Edición de prueba eliminada (%). Ahora puedes borrar las cuentas de prueba en Authentication → Users.', v_exchange;
end $$;

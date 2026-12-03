-- =====================================================================
-- EDICIÓN DE PRUEBA · REINICIAR (para repetir el laboratorio)
-- ---------------------------------------------------------------------
-- Borra todos los datos de la edición 'prueba-2026' (deseos, cartas,
-- elecciones, pistas…) y la devuelve a la etapa inicial. Conserva la
-- edición y sus dos participantes de prueba.
--
-- Solo afecta a filas cuyo exchange_id es el de 'prueba-2026'. Aborta si
-- la edición no existe. Nunca toca 'weihnachten-2026'.
--
-- Las imágenes subidas durante las pruebas quedan en Storage: bórralas
-- desde Storage → christmas-private → carpeta <exchange_id de prueba>.
-- =====================================================================

do $$
declare
  v_exchange uuid;
begin
  select id into v_exchange from public.christmas_exchanges where slug = 'prueba-2026';
  if v_exchange is null then
    raise exception 'No existe la edición prueba-2026.';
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

  update public.christmas_exchanges
     set config_version = 0, celebration_at = null, budget_max = null,
         wishes_deadline = null, gifts_deadline = null, description = null,
         proposed_by = null, proposed_at = null, config_confirmed_at = null,
         letters_revealed_at = null, completed_at = null
   where id = v_exchange;

  update public.christmas_participants
     set intro_seen_at = null
   where exchange_id = v_exchange;

  raise notice 'Edición de prueba reiniciada (%).', v_exchange;
end $$;

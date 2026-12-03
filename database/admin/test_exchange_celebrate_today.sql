-- =====================================================================
-- EDICIÓN DE PRUEBA · ADELANTAR EL ENCUENTRO A HOY (solo 'prueba-2026')
-- ---------------------------------------------------------------------
-- Para validar la Etapa VIII sin esperar: mueve la fecha del encuentro de
-- la edición de prueba a dentro de 10 minutos (hora del servidor), de
-- modo que hoy ya es «el día del encuentro» en Lima y se habilita la
-- confirmación de la celebración.
--
-- - Solo afecta a la fila con slug 'prueba-2026'. Nunca toca la edición
--   real 'weihnachten-2026'. Aborta si la edición no existe.
-- - No cambia la versión del acuerdo: es un atajo de pruebas, no una
--   propuesta. Si la fecha sugerida para los regalos quedaba después de
--   hoy, se vacía.
-- - Si lo ejecutas entre las 23:50 y las 23:59 de Lima, el encuentro
--   caería mañana: espera a pasada la medianoche.
-- - Avisa en vivo a los dispositivos abiertos (pulso de Realtime).
-- =====================================================================

do $$
declare
  v_exchange uuid;
begin
  select id into v_exchange from public.christmas_exchanges where slug = 'prueba-2026';
  if v_exchange is null then
    raise exception 'No existe la edición prueba-2026.';
  end if;

  update public.christmas_exchanges
     set celebration_at = date_trunc('minute', now()) + interval '10 minutes',
         gifts_deadline = case
           when gifts_deadline > (now() at time zone 'America/Lima')::date then null
           else gifts_deadline end
   where id = v_exchange;

  insert into public.christmas_exchange_pulse as x (exchange_id, revision, updated_at)
  values (v_exchange, 1, now())
  on conflict (exchange_id) do update set revision = x.revision + 1, updated_at = now();
end $$;

select slug,
       to_char(celebration_at at time zone 'America/Lima', 'DD/MM/YYYY HH24:MI') as encuentro_hora_lima,
       (now() >= ((celebration_at at time zone 'America/Lima')::date::timestamp at time zone 'America/Lima'))
         as confirmacion_habilitada
from public.christmas_exchanges
where slug = 'prueba-2026';

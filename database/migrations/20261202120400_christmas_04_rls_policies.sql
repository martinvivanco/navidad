-- =====================================================================
-- 04 · POLÍTICAS RLS (solo lectura)
-- ---------------------------------------------------------------------
-- No existen políticas INSERT/UPDATE/DELETE: los roles de la API tampoco
-- tienen esos privilegios (migración 01). Toda escritura pasa por RPC.
-- Las funciones auxiliares se envuelven en (select ...) para que Postgres
-- las evalúe una sola vez por consulta.
-- =====================================================================

-- Intercambio: solo sus participantes.
create policy christmas_exchanges_select on public.christmas_exchanges
  for select to authenticated
  using ((select christmas_private.is_participant(id)));

-- Participantes: ambos se ven entre sí (sin user_id, ver grants de columna).
create policy christmas_participants_select on public.christmas_participants
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Confirmaciones de configuración: estado compartible.
create policy christmas_config_confirmations_select on public.christmas_configuration_confirmations
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Cartas: solo fecha de sellado, compartible.
create policy christmas_letters_select on public.christmas_letters
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Deseos: los propios siempre; los de la pareja solo tras el doble sellado.
create policy christmas_wishes_select on public.christmas_wishes
  for select to authenticated
  using (
    owner_participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.letters_revealed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Elección secreta: solo su autor, hasta completar el intercambio.
create policy christmas_selections_select on public.christmas_selections
  for select to authenticated
  using (
    chooser_participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.is_completed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Pistas: el autor siempre; el receptor solo cuando release_at <= now()
-- (hora del servidor, no del dispositivo).
create policy christmas_clues_select on public.christmas_clues
  for select to authenticated
  using (
    author_participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      release_at is not null
      and release_at <= now()
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Predicciones: privadas hasta completar.
create policy christmas_predictions_select on public.christmas_predictions
  for select to authenticated
  using (
    participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.is_completed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Detalle secreto: siempre privado.
create policy christmas_secret_details_select on public.christmas_secret_details
  for select to authenticated
  using (participant_id = (select christmas_private.current_participant_id(exchange_id)));

-- Confirmaciones de celebración: compartibles.
create policy christmas_completion_confirmations_select on public.christmas_completion_confirmations
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

-- Recuerdos: los propios siempre; los de la pareja tras completar.
create policy christmas_memories_select on public.christmas_memories
  for select to authenticated
  using (
    participant_id = (select christmas_private.current_participant_id(exchange_id))
    or (
      (select christmas_private.is_completed(exchange_id))
      and (select christmas_private.is_participant(exchange_id))
    )
  );

-- Pulso (Realtime): solo participantes.
create policy christmas_exchange_pulse_select on public.christmas_exchange_pulse
  for select to authenticated
  using ((select christmas_private.is_participant(exchange_id)));

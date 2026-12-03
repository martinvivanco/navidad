-- =====================================================================
-- El arte de desear · 07 · Privacidad del motivo de reapertura (Fase 3)
-- ---------------------------------------------------------------------
-- Tras completar el intercambio, ambos pueden leer las elecciones para el
-- recuerdo final. El motivo opcional de una reapertura («está agotado»)
-- se presentó como privado: se retira el permiso de lectura sobre esa
-- columna. Las RPC (SECURITY DEFINER) no se ven afectadas.
--
-- Aditivo y repetible: solo cambia privilegios de una tabla christmas_*.
-- No borra datos ni toca objetos de otras aplicaciones.
-- =====================================================================

revoke select on public.christmas_selections from authenticated;
grant select (
  chooser_participant_id, exchange_id, wish_id, status,
  confirmed_at, reopened_at, reopen_count, created_at, updated_at
) on public.christmas_selections to authenticated;

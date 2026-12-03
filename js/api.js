/**
 * Acceso a datos. Toda escritura pasa por funciones RPC que validan las
 * reglas en el servidor; este módulo solo traduce errores y evita
 * consultas duplicadas.
 */
import { supabase } from './supabase-client.js';
import { config } from './config.js';
import { toAppError } from './errors.js';

export async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toAppError(error);
  return data;
}

let inflightState = null;

/**
 * Estado compartido del intercambio. Las llamadas simultáneas comparten
 * petición, salvo con { fresh: true }: tras una acción hay que pedir un
 * estado nuevo, nunca reutilizar uno solicitado antes de la acción.
 */
export function fetchState({ fresh = false } = {}) {
  if (!inflightState || fresh) {
    const request = rpc('christmas_get_state', { p_slug: config.exchangeSlug })
      .finally(() => { if (inflightState === request) inflightState = null; });
    inflightState = request;
  }
  return inflightState;
}

export function acknowledgePasswordChange(exchangeId) {
  return rpc('christmas_acknowledge_password_change', { p_exchange_id: exchangeId });
}

export function markIntroSeen(exchangeId) {
  return rpc('christmas_mark_intro_seen', { p_exchange_id: exchangeId });
}

/**
 * Sincronización en vivo: se suscribe al pulso del intercambio (una fila
 * con un contador, sin datos privados) y avisa para volver a pedir el
 * estado. Devuelve una función para cancelar la suscripción.
 */
export function subscribeToPulse(exchangeId, onPulse) {
  const channel = supabase
    .channel(`christmas-pulse-${exchangeId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'christmas_exchange_pulse', filter: `exchange_id=eq.${exchangeId}` },
      () => onPulse(),
    )
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

// ---------------------------------------------------------------------
// Etapa I · Acuerdo
// ---------------------------------------------------------------------
export function proposeConfiguration(exchangeId, values) {
  return rpc('christmas_propose_configuration', {
    p_exchange_id: exchangeId,
    p_celebration_at: values.celebrationAt,
    p_budget_max: values.budget,
    p_wishes_deadline: values.wishesDeadline || null,
    p_gifts_deadline: values.giftsDeadline || null,
    p_description: values.description || null,
  });
}

export function confirmConfiguration(exchangeId, version) {
  return rpc('christmas_confirm_configuration', { p_exchange_id: exchangeId, p_config_version: version });
}

// ---------------------------------------------------------------------
// Etapas II–IV · Deseos y cartas
// Las lecturas pasan por RLS: los deseos de la pareja solo llegan tras el
// doble sellado, aunque se pidan antes.
// ---------------------------------------------------------------------
const WISH_COLUMNS = [
  'id', 'owner_participant_id', 'position', 'title', 'reason', 'reference_url',
  'approx_price', 'color', 'size_label', 'model', 'notes', 'image_path', 'updated_at',
].join(',');

export async function listWishes(ownerParticipantId) {
  const { data, error } = await supabase
    .from('christmas_wishes')
    .select(WISH_COLUMNS)
    .eq('owner_participant_id', ownerParticipantId)
    .order('position', { ascending: true });
  if (error) throw toAppError(error);
  return data ?? [];
}

export function saveWish(exchangeId, wishId, data) {
  return rpc('christmas_save_wish', { p_exchange_id: exchangeId, p_wish_id: wishId ?? null, p_data: data });
}

export function deleteWish(exchangeId, wishId) {
  return rpc('christmas_delete_wish', { p_exchange_id: exchangeId, p_wish_id: wishId });
}

export function reorderWishes(exchangeId, wishIds) {
  return rpc('christmas_reorder_wishes', { p_exchange_id: exchangeId, p_wish_ids: wishIds });
}

export function sealLetter(exchangeId) {
  return rpc('christmas_seal_letter', { p_exchange_id: exchangeId });
}

export function unsealLetter(exchangeId) {
  return rpc('christmas_unseal_letter', { p_exchange_id: exchangeId });
}

// ---------------------------------------------------------------------
// Etapa V · Elección secreta (solo legible por su autor)
// ---------------------------------------------------------------------
export async function getMySelection(chooserParticipantId) {
  const { data, error } = await supabase
    .from('christmas_selections')
    .select('wish_id,status,confirmed_at,reopened_at,reopen_count')
    .eq('chooser_participant_id', chooserParticipantId);
  if (error) throw toAppError(error);
  return data?.[0] ?? null;
}

export function confirmSelection(exchangeId, wishId) {
  return rpc('christmas_confirm_selection', { p_exchange_id: exchangeId, p_wish_id: wishId });
}

export function reopenSelection(exchangeId, reason) {
  return rpc('christmas_reopen_selection', { p_exchange_id: exchangeId, p_reason: reason || null });
}

// ---------------------------------------------------------------------
// Etapa VI · Pistas
// La RLS solo entrega las pistas de la pareja cuya hora de revelación ya
// pasó según el reloj del servidor; las propias llegan siempre.
// ---------------------------------------------------------------------
const CLUE_COLUMNS = [
  'id', 'author_participant_id', 'kind', 'song_title', 'song_artist', 'link_url',
  'comment', 'image_path', 'riddle_text', 'release_at', 'updated_at',
].join(',');

export async function listClues(authorParticipantId) {
  const { data, error } = await supabase
    .from('christmas_clues')
    .select(CLUE_COLUMNS)
    .eq('author_participant_id', authorParticipantId)
    .order('release_at', { ascending: true });
  if (error) throw toAppError(error);
  return data ?? [];
}

/** Todas las pistas legibles del intercambio (las de la pareja, solo reveladas). */
export async function listExchangeClues(exchangeId) {
  const { data, error } = await supabase
    .from('christmas_clues')
    .select(CLUE_COLUMNS)
    .eq('exchange_id', exchangeId)
    .order('release_at', { ascending: true });
  if (error) throw toAppError(error);
  return data ?? [];
}

export function saveClue(exchangeId, kind, data) {
  return rpc('christmas_save_clue', { p_exchange_id: exchangeId, p_kind: kind, p_data: data });
}

/** releaseAt null = revelar ahora; instante futuro = programar. */
export function publishClue(exchangeId, kind, releaseAt = null) {
  return rpc('christmas_publish_clue', { p_exchange_id: exchangeId, p_kind: kind, p_release_at: releaseAt });
}

export function unpublishClue(exchangeId, kind) {
  return rpc('christmas_unpublish_clue', { p_exchange_id: exchangeId, p_kind: kind });
}

export function deleteClue(exchangeId, kind) {
  return rpc('christmas_delete_clue', { p_exchange_id: exchangeId, p_kind: kind });
}

// ---------------------------------------------------------------------
// Etapa VII · El detalle que no pediste (siempre privado)
// ---------------------------------------------------------------------
export async function getMyDetail(participantId) {
  const { data, error } = await supabase
    .from('christmas_secret_details')
    .select('prepared_at,private_note,updated_at')
    .eq('participant_id', participantId);
  if (error) throw toAppError(error);
  return data?.[0] ?? null;
}

export function setSecretDetail(exchangeId, prepared, note) {
  return rpc('christmas_set_secret_detail', { p_exchange_id: exchangeId, p_prepared: prepared, p_note: note || null });
}

// ---------------------------------------------------------------------
// Etapa VIII · Predicción y celebración
// ---------------------------------------------------------------------
export async function getMyPrediction(participantId) {
  const { data, error } = await supabase
    .from('christmas_predictions')
    .select('predicted_wish_id,note,updated_at')
    .eq('participant_id', participantId);
  if (error) throw toAppError(error);
  return data?.[0] ?? null;
}

/** wishId null = «prefiero no adivinar». */
export function savePrediction(exchangeId, wishId, note) {
  return rpc('christmas_save_prediction', { p_exchange_id: exchangeId, p_wish_id: wishId, p_note: note || null });
}

export function confirmCelebration(exchangeId) {
  return rpc('christmas_confirm_celebration', { p_exchange_id: exchangeId });
}

export function withdrawCelebration(exchangeId) {
  return rpc('christmas_withdraw_celebration', { p_exchange_id: exchangeId });
}

// ---------------------------------------------------------------------
// Recuerdo final (legible por ambos solo tras completar)
// ---------------------------------------------------------------------
async function selectByExchange(table, columns, exchangeId) {
  const { data, error } = await supabase.from(table).select(columns).eq('exchange_id', exchangeId);
  if (error) throw toAppError(error);
  return data ?? [];
}

export function listSelections(exchangeId) {
  return selectByExchange('christmas_selections', 'chooser_participant_id,wish_id,status,confirmed_at', exchangeId);
}

export function listPredictions(exchangeId) {
  return selectByExchange('christmas_predictions', 'participant_id,predicted_wish_id,note', exchangeId);
}

export function listMemories(exchangeId) {
  return selectByExchange('christmas_memories', 'participant_id,reflection,photo_path,updated_at', exchangeId);
}

export function saveMemory(exchangeId, reflection, photoPath) {
  return rpc('christmas_save_memory', { p_exchange_id: exchangeId, p_reflection: reflection || null, p_photo_path: photoPath || null });
}

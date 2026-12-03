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

/** Estado compartido del intercambio. Llamadas simultáneas comparten petición. */
export function fetchState() {
  if (!inflightState) {
    inflightState = rpc('christmas_get_state', { p_slug: config.exchangeSlug })
      .finally(() => { inflightState = null; });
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

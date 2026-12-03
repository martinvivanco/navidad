/**
 * Novedades de pistas por dispositivo: cuántas pistas reveladas de la
 * pareja ya se vieron aquí. Módulo pequeño para que el inicio no tenga
 * que cargar toda la vista de pistas.
 */
const seenKey = (state) => `el-arte-de-desear.clues-seen.${state.exchange.id}.${state.me.participant_id}`;

function partnerReleased(state) {
  return state.partner ? Number(state.progress[state.partner.role]?.clues_released) || 0 : 0;
}

/** Pistas reveladas de la pareja que todavía no se vieron en este dispositivo. */
export function unseenPartnerClues(state) {
  let seen = 0;
  try { seen = Number(localStorage.getItem(seenKey(state))) || 0; } catch { /* sin almacenamiento */ }
  return Math.max(0, partnerReleased(state) - seen);
}

export function markCluesSeen(state) {
  try { localStorage.setItem(seenKey(state), String(partnerReleased(state))); } catch { /* sin efecto */ }
}


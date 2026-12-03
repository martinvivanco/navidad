/** Piezas de interfaz compartidas por las vistas de las etapas. */
import { h, isSafeHref, formatPEN } from '../ui.js';
import { icon } from '../icons.js';
import { privateImage } from '../images.js';
import { characterAvatar, CHARACTERS } from '../characters.js';
import { formatShortDateTime } from '../time.js';

export const ROMAN = ['I', 'II', 'III'];

export function pageHeader({ kicker, title, lead }) {
  return h('header', { class: 'page-header' },
    kicker ? h('p', { class: 'page-header__kicker' }, kicker) : null,
    h('h1', { class: 'page-header__title' }, title),
    lead ? h('p', { class: 'page-header__lead' }, lead) : null,
  );
}

/** Intervención contextual de Polar, Sapi o Copito. */
export function characterNote(name, text, ...extra) {
  return h('aside', { class: 'character-note', 'aria-label': `Mensaje de ${name}` },
    characterAvatar(name),
    h('div', {},
      h('p', { class: 'character-note__name' }, name, h('span', { class: 'character-note__role' }, ` · ${CHARACTERS[name]?.role ?? ''}`)),
      h('p', { class: 'character-note__text' }, text),
      extra.length ? h('p', { class: 'character-note__extra' }, ...extra) : null),
  );
}

/** Aviso con tono: info | success | warning | error. Usa texto, no solo color. */
export function notice(text, tone = 'info', ...extra) {
  const labels = { info: 'Nota', success: 'Hecho', warning: 'Atención', error: 'Error' };
  return h('div', { class: `notice notice--${tone}`, role: tone === 'error' ? 'alert' : null },
    h('strong', { class: 'notice__label' }, `${labels[tone]}: `),
    h('span', {}, text),
    extra.length ? h('span', { class: 'notice__extra' }, ' ', ...extra) : null,
  );
}

/** Sección bloqueada: explica por qué y qué la habilitará. */
export function lockedPanel({ title, reason, unlocksWhen, action }) {
  return h('section', { class: 'locked paper', 'aria-labelledby': 'locked-title' },
    h('div', { class: 'locked__icon' }, icon('lock', { size: 28 })),
    h('h2', { class: 'locked__title', id: 'locked-title' }, title),
    h('p', { class: 'locked__reason' }, reason),
    unlocksWhen ? h('p', { class: 'locked__when' }, h('strong', {}, 'Se abrirá cuando: '), unlocksWhen) : null,
    action ?? null,
  );
}

/** Lista de requisitos con estado textual (✓ / pendiente). */
export function checklist(items, label) {
  return h('ul', { class: 'checklist checklist--light', 'aria-label': label },
    items.map(([ok, text]) => h('li', { 'data-ok': String(Boolean(ok)) },
      text, h('span', { class: 'visually-hidden' }, ok ? ' (cumplido)' : ' (pendiente)'))));
}

/** Contenido completo de un deseo (sobres, elección, carta sellada). */
export function wishDetails(wish, { headingLevel = 3, numeral, compact = false } = {}) {
  const heading = h(`h${headingLevel}`, { class: 'wish__title' }, wish.title || 'Deseo sin nombre');
  const details = [
    ['Precio aproximado', wish.approx_price != null ? formatPEN(wish.approx_price) : null],
    ['Color', wish.color],
    ['Talla o tamaño', wish.size_label],
    ['Modelo', wish.model],
    ['Observaciones', wish.notes],
  ].filter(([, value]) => value);

  return h('div', { class: `wish${compact ? ' wish--compact' : ''}` },
    numeral ? h('p', { class: 'wish__numeral', 'aria-hidden': 'true' }, numeral) : null,
    heading,
    wish.reason ? h('blockquote', { class: 'wish__reason' }, h('p', {}, wish.reason)) : null,
    wish.image_path && !compact ? privateImage(wish.image_path, `Fotografía de referencia de «${wish.title || 'este deseo'}»`, 'wish__photo') : null,
    details.length ? h('dl', { class: 'wish__details' },
      details.flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)])) : null,
    wish.reference_url && isSafeHref(wish.reference_url)
      ? h('a', { class: 'wish__link', href: wish.reference_url, target: '_blank', rel: 'noopener noreferrer' },
        'Ver la referencia', icon('external', { size: 16 }), h('span', { class: 'visually-hidden' }, ' (se abre en otra pestaña)'))
      : null,
  );
}

/** Estado compartible de un participante (sin secretos). */
export function personCard(progress) {
  const items = [
    [progress.config_confirmed, progress.config_confirmed ? 'Acuerdo confirmado' : 'Acuerdo por confirmar'],
    [Boolean(progress.letter_sealed_at), progress.letter_sealed_at ? 'Carta sellada' : 'Carta sin sellar'],
    [progress.selection_status === 'confirmed', {
      confirmed: 'Regalo elegido', reopened: 'Elección en revisión', pending: 'Regalo por elegir',
    }[progress.selection_status] || 'Regalo por elegir'],
    [progress.clues_released > 0, progress.clues_released === 0
      ? 'Sin pistas reveladas'
      : `${progress.clues_released} ${progress.clues_released === 1 ? 'pista revelada' : 'pistas reveladas'}`],
    [Boolean(progress.celebration_confirmed_at), progress.celebration_confirmed_at ? 'Celebración confirmada' : 'Celebración por confirmar'],
  ];
  return h('article', { class: 'person' },
    h('h3', { class: 'person__name' }, progress.is_me ? `${progress.display_name} (tú)` : progress.display_name),
    h('ul', { class: 'person__list' },
      items.map(([done, label]) => h('li', { 'data-done': String(Boolean(done)) },
        label, h('span', { class: 'visually-hidden' }, done ? ' (hecho)' : ' (pendiente)')))));
}

/** Participantes en orden estable: primero quien mira. */
export function rolesMeFirst(state) {
  return Object.keys(state.progress).sort((a, b) =>
    (state.progress[b].is_me ? 1 : 0) - (state.progress[a].is_me ? 1 : 0) || a.localeCompare(b));
}

export const CLUE_KINDS = {
  song: { title: 'Una canción', icon: 'music' },
  image: { title: 'Un fragmento visual', icon: 'image' },
  riddle: { title: 'Un acertijo', icon: 'riddle' },
};

/** Contenido de una pista (lectura). */
export function clueContent(clue, { authorName } = {}) {
  const parts = [];
  if (clue.kind === 'song') {
    parts.push(h('p', { class: 'clue__song' },
      h('span', { class: 'clue__song-title' }, clue.song_title || 'Canción sin título'),
      clue.song_artist ? h('span', { class: 'clue__song-artist' }, ` · ${clue.song_artist}`) : null));
    if (clue.link_url && isSafeHref(clue.link_url)) {
      parts.push(h('a', { class: 'clue__link', href: clue.link_url, target: '_blank', rel: 'noopener noreferrer' },
        'Escuchar la canción', icon('external', { size: 16 }), h('span', { class: 'visually-hidden' }, ' (se abre en otra pestaña)')));
    }
  } else if (clue.kind === 'image') {
    if (clue.image_path) {
      parts.push(privateImage(clue.image_path, `Fragmento visual${authorName ? ` dejado por ${authorName}` : ''}`, 'clue__image'));
    }
  } else if (clue.riddle_text) {
    parts.push(h('p', { class: 'clue__riddle' }, clue.riddle_text));
  }
  if (clue.comment) parts.push(h('p', { class: 'clue__comment' }, clue.comment));
  return h('div', { class: 'clue__content' }, parts);
}

export function releasedLabel(clue) {
  return `Revelada el ${formatShortDateTime(clue.release_at)}`;
}

/** Piezas de interfaz compartidas por las vistas de las etapas. */
import { h, isSafeHref, formatPEN } from '../ui.js';
import { icon } from '../icons.js';
import { privateImage } from '../images.js';

export const ROMAN = ['I', 'II', 'III'];

export function pageHeader({ kicker, title, lead }) {
  return h('header', { class: 'page-header' },
    kicker ? h('p', { class: 'page-header__kicker' }, kicker) : null,
    h('h1', { class: 'page-header__title' }, title),
    lead ? h('p', { class: 'page-header__lead' }, lead) : null,
  );
}

/** Intervención contextual de Polar, Sapi o Copito. */
export function characterNote(name, text) {
  const roles = { Polar: 'Guardián del árbol', Sapi: 'Inspector de secretos', Copito: 'Mensajero de los deseos' };
  return h('aside', { class: 'character-note', 'aria-label': `Mensaje de ${name}` },
    h('span', { class: 'character-note__badge', 'aria-hidden': 'true' }, name[0]),
    h('div', {},
      h('p', { class: 'character-note__name' }, name, h('span', { class: 'character-note__role' }, ` · ${roles[name] ?? ''}`)),
      h('p', { class: 'character-note__text' }, text)),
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

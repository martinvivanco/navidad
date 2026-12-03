/**
 * #/su-carta — Etapa IV. Antes del doble sellado solo se ve un sobre
 * cerrado (la base de datos no entrega los deseos). Después, tres sobres
 * que se abren en cualquier orden; los ya abiertos se recuerdan en este
 * dispositivo para no repetir la animación.
 *
 * La apertura es una interacción estética: la privacidad real la
 * garantiza RLS, no esta vista.
 */
import { h, fill } from '../ui.js';
import { listWishes } from '../api.js';
import { pageHeader, notice, characterNote, wishDetails, ROMAN } from './components.js';

const openedKey = (state) => `el-arte-de-desear.opened.${state.exchange.id}.${state.me.participant_id}`;
function readOpened(state) {
  try { return new Set(JSON.parse(localStorage.getItem(openedKey(state))) ?? []); } catch { return new Set(); }
}
function saveOpened(state, set) {
  try { localStorage.setItem(openedKey(state), JSON.stringify([...set])); } catch { /* sin almacenamiento */ }
}

function closedLetter(state) {
  const partnerName = state.partner?.display_name ?? 'tu pareja';
  const mine = Boolean(state.progress[state.me.role]?.letter_sealed_at);
  const theirs = Boolean(state.partner && state.progress[state.partner.role]?.letter_sealed_at);
  let text;
  let note = null;
  if (theirs && !mine) {
    text = `La carta de ${partnerName} ya está sellada. Se abrirá en cuanto selles la tuya.`;
    note = characterNote('Copito', `Copito informa que ${partnerName} acaba de sellar su carta.`);
  } else if (mine && !theirs) {
    text = `Tu carta ya está lista. La de ${partnerName} sigue abierta: sus deseos se mostrarán cuando también la selle.`;
    note = characterNote('Copito', 'Tu carta está lista. Copito está esperando que llegue la segunda.');
  } else {
    text = `${partnerName} todavía está escribiendo. Sus deseos permanecerán en secreto hasta que ambas cartas estén selladas.`;
    note = characterNote('Sapi', 'Informe de Sapi: el expediente permanece bajo estricta confidencialidad.');
  }
  return [
    h('section', { class: 'closed-letter', 'aria-labelledby': 'closed-title' },
      h('div', { class: `envelope-art${theirs ? '' : ' envelope-art--waiting'}`, 'aria-hidden': 'true' },
        h('div', { class: 'envelope-art__body' }), h('div', { class: 'envelope-art__flap' }),
        theirs ? h('div', { class: 'seal envelope-art__seal' }, '✦') : null),
      h('h2', { class: 'closed-letter__title', id: 'closed-title' }, theirs ? 'Un sobre sellado' : 'Un sobre todavía abierto'),
      h('p', { class: 'closed-letter__text' }, text)),
    note,
    mine ? null : h('div', { class: 'stage-actions' }, h('a', { class: 'btn btn--primary', href: '#/mi-carta' }, 'Ir a mi carta')),
  ];
}

function envelope(state, wish, index, opened, onOpened) {
  const numeral = ROMAN[index];
  const cardId = `wish-card-${wish.id}`;
  const isOpen = opened.has(wish.id);
  const card = h('div', { class: 'envelope__card', id: cardId, hidden: !isOpen },
    wishDetails(wish, { numeral, headingLevel: 3 }));
  const button = h('button', {
    class: 'envelope__closed', type: 'button', 'aria-expanded': String(isOpen), 'aria-controls': cardId, hidden: isOpen,
  },
  h('span', { class: 'envelope__flap', 'aria-hidden': 'true' }),
  h('span', { class: 'seal envelope__seal', 'aria-hidden': 'true' }, numeral),
  h('span', { class: 'envelope__label' }, `Abrir el sobre ${numeral}`));

  const item = h('li', { class: `envelope${isOpen ? ' is-open' : ''}` }, button, card);
  button.addEventListener('click', () => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    button.setAttribute('aria-expanded', 'true');
    item.classList.add('is-opening');
    setTimeout(() => {
      button.hidden = true;
      card.hidden = false;
      item.classList.remove('is-opening');
      item.classList.add('is-open');
      card.querySelector('.wish__title')?.setAttribute('tabindex', '-1');
      card.querySelector('.wish__title')?.focus({ preventScroll: false });
      opened.add(wish.id);
      saveOpened(state, opened);
      onOpened();
    }, reduced ? 0 : 850);
  });
  return item;
}

export async function partnerLetterView(ctx) {
  const { state } = ctx;
  const partnerName = state.partner?.display_name ?? 'tu pareja';
  const revealed = Boolean(state.exchange.letters_revealed_at);
  const header = pageHeader({
    kicker: 'Etapa IV · Revelación de los deseos',
    title: `La carta de ${partnerName}`,
    lead: revealed
      ? 'Seis deseos han sido escritos. Es momento de descubrirlos.'
      : 'Hay deseos que se escriben en cartas y otros que encuentran la manera de hacerse realidad.',
  });
  const container = h('div', { class: 'stage' });

  if (!revealed || !state.partner) {
    fill(container, header, closedLetter(state));
    return container;
  }

  const wishes = await listWishes(state.partner.participant_id);
  const opened = readOpened(state);
  const selectionStatus = state.progress[state.me.role]?.selection_status;
  const footer = h('div', { class: 'stage-actions', 'aria-live': 'polite' });

  const updateFooter = () => {
    const all = wishes.every((w) => opened.has(w.id));
    footer.replaceChildren();
    if (selectionStatus === 'confirmed') {
      footer.append(h('a', { class: 'btn btn--ghost', href: '#/eleccion' }, 'Ver mi elección secreta'));
    } else if (all) {
      footer.append(
        h('p', { class: 'stage-actions__hint' }, 'Ya conoces sus tres deseos. Ahora te toca elegir uno en secreto.'),
        h('a', { class: 'btn btn--primary', href: '#/eleccion' }, 'Elegir uno de sus deseos'));
    } else {
      footer.append(h('p', { class: 'stage-actions__hint' },
        `Abre los sobres en el orden que quieras. ${opened.size} de ${wishes.length} abiertos.`));
    }
  };

  fill(container,
    header,
    wishes.length < 3 ? notice('No se pudieron cargar todos los deseos. Recarga la página.', 'warning') : null,
    h('ol', { class: 'envelopes', 'aria-label': `Los deseos de ${partnerName}` },
      wishes.map((wish, index) => envelope(state, wish, index, opened, updateFooter))),
    footer,
  );
  updateFooter();
  return container;
}

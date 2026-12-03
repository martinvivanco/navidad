/**
 * #/recuerdo — «Nuestra pequeña Navidad». Se abre cuando ambos confirmaron
 * la celebración: a partir de ahí la RLS permite a los dos leer las
 * elecciones, las predicciones y los recuerdos. No hay puntuaciones ni
 * ganadores. Lo único editable es el recuerdo propio (reflexión y foto).
 */
import { h, fill, textareaField, formAlert, setBusy, toast, revealIfHidden } from '../ui.js';
import {
  listWishes, listSelections, listPredictions, listExchangeClues, listMemories, saveMemory,
} from '../api.js';
import { removeImage, privateImage } from '../images.js';
import { formatDate, formatShortDateTime, limaParts, limaYear, serverNow, atEnd } from '../time.js';
import { treeArt, treeModel } from '../tree.js';
import { icon } from '../icons.js';
import {
  pageHeader, characterNote, lockedPanel, wishDetails, clueContent, releasedLabel, rolesMeFirst, CLUE_KINDS, ROMAN,
} from './components.js';
import { photoPicker } from './photo-picker.js';

const FINAL_PHRASE = 'Algunos regalos terminan cuando se abre el envoltorio. Otros apenas comienzan a convertirse en recuerdos.';

function choiceCard({ chooser, receiver, wish, wishIndex, prediction, receiverWishes }) {
  let guess;
  if (!prediction) {
    guess = `${receiver.display_name} no dejó una predicción.`;
  } else if (!prediction.predicted_wish_id) {
    guess = `${receiver.display_name} prefirió no adivinar.`;
  } else {
    const predicted = receiverWishes.find((w) => w.id === prediction.predicted_wish_id);
    guess = `${receiver.display_name} creía que recibiría «${predicted?.title ?? 'uno de sus deseos'}».`;
  }
  return h('article', { class: 'memory-choice paper' },
    h('p', { class: 'memory-choice__kicker' }, `${chooser.display_name} eligió para ${receiver.display_name}`),
    wish
      ? wishDetails(wish, { headingLevel: 3, numeral: ROMAN[wishIndex] })
      : h('h3', { class: 'wish__title' }, 'Un deseo que ya no está en la carta'),
    h('div', { class: 'memory-choice__guess' },
      h('p', { class: 'memory-choice__guess-text' }, guess),
      prediction?.note ? h('blockquote', { class: 'memory-choice__note' }, h('p', {}, prediction.note)) : null));
}

function letterColumn(person, wishes, chosenId) {
  return h('article', { class: 'memory-letter' },
    h('h3', { class: 'memory-letter__title' }, `La carta de ${person.display_name}`),
    h('ol', { class: 'memory-letter__list' },
      wishes.map((wish, index) => h('li', { class: wish.id === chosenId ? 'is-chosen' : null },
        wishDetails(wish, { headingLevel: 4, numeral: ROMAN[index], compact: true }),
        wish.id === chosenId ? h('span', { class: 'badge badge--ok' }, icon('gift', { size: 14 }), 'El deseo elegido') : null))));
}

function cluesColumn(person, clues) {
  return h('article', { class: 'memory-clues' },
    h('h3', { class: 'memory-clues__title' }, `Las pistas de ${person.display_name}`),
    clues.length
      ? h('ul', { class: 'clue-cards' }, clues.map((clue) => h('li', {},
        h('article', { class: 'clue-card paper is-open', 'data-kind': clue.kind },
          h('header', { class: 'clue-card__head' },
            h('span', { class: 'clue-card__icon' }, icon(CLUE_KINDS[clue.kind].icon, { size: 22 })),
            h('h4', { class: 'clue-card__title' }, CLUE_KINDS[clue.kind].title),
            h('p', { class: 'clue-card__meta' }, releasedLabel(clue))),
          clueContent(clue, { authorName: person.display_name })))))
      : h('p', { class: 'memory__empty' }, 'No dejó pistas: prefirió el misterio completo.'));
}

function myMemoryForm(ctx, memory, { onCancel } = {}) {
  const { state, guard } = ctx;
  const reflection = textareaField({
    label: '¿Qué te llevas de esta Navidad?', name: 'reflection', maxlength: 2000, rows: 5, value: memory?.reflection ?? '',
    hint: 'Unas palabras para releer dentro de un año.',
  });
  const picker = photoPicker({
    label: 'Una fotografía del encuentro (opcional)',
    hint: 'Se guarda de forma privada: solo la veremos nosotros dos.',
    current: memory?.photo_path ?? null,
    alt: 'Tu fotografía del encuentro',
    onChange: () => { guard.dirty = true; },
  });
  const status = h('p', { class: 'memory__status', role: 'status' },
    memory ? `Guardado el ${atEnd(formatShortDateTime(memory.updated_at))}` : '');
  const alert = formAlert();
  const save = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Guardar mi recuerdo');
  const cancel = onCancel ? h('button', { class: 'btn btn--ghost', type: 'button' }, 'Cancelar') : null;
  cancel?.addEventListener('click', () => { guard.dirty = false; onCancel(); });
  const form = h('form', { class: 'memory-form paper', novalidate: true, 'aria-labelledby': 'my-memory-title' },
    h('h3', { class: 'memory-form__title', id: 'my-memory-title' }, `Las palabras de ${state.me.display_name} (tú)`),
    reflection.wrapper, picker.el, status, alert.el,
    h('div', { class: 'form__actions' }, cancel, save));

  form.addEventListener('input', () => { guard.dirty = true; alert.clear(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = reflection.input.value.trim();
    if (!text && !picker.hasPhoto()) {
      alert.show('Escribe unas palabras o elige una fotografía antes de guardar.');
      reflection.input.focus();
      return;
    }
    setBusy(save, true, 'Guardando…');
    let photo = null;
    try {
      photo = await picker.commit(state, 'memories');
      const result = await saveMemory(state.exchange.id, text, photo.path);
      if (result?.previous_photo_path) removeImage(result.previous_photo_path);
      guard.dirty = false;
      focusMemoryAfterRender = true;
      toast('Tu recuerdo quedó guardado.');
      ctx.refresh();
    } catch (error) {
      picker.rollback(photo);
      setBusy(save, false);
      alert.show(error.message);
    }
  });
  return form;
}

/** Tras guardar, el foco vuelve al botón «Editar» de la tarjeta ya guardada. */
let focusMemoryAfterRender = false;

function memoryCard(title, memory, { emptyText, photoAlt, extra = [] } = {}) {
  const hasContent = memory && (memory.reflection || memory.photo_path);
  return h('article', { class: 'memory-words paper' },
    h('h3', { class: 'memory-words__title' }, title),
    hasContent ? null : h('p', { class: 'memory__empty' }, emptyText),
    memory?.reflection ? h('blockquote', { class: 'memory-words__text' }, h('p', {}, memory.reflection)) : null,
    memory?.photo_path ? privateImage(memory.photo_path, photoAlt, 'memory-words__photo') : null,
    extra);
}

function partnerMemory(person, memory) {
  return memoryCard(`Las palabras de ${person.display_name}`, memory,
    { emptyText: `${person.display_name} todavía no ha escrito sus palabras.`, photoAlt: `Fotografía del encuentro de ${person.display_name}` });
}

/**
 * Recuerdo propio: si ya está guardado se muestra igual que el de la
 * pareja (como quedará en el recuerdo), con un botón para editarlo; si no,
 * directamente el formulario.
 */
function myMemory(ctx, memory) {
  const hasContent = memory && (memory.reflection || memory.photo_path);
  if (!hasContent) return myMemoryForm(ctx, memory);

  const slot = h('div', { class: 'memory-slot' });
  const showCard = (focus) => {
    const edit = h('button', { class: 'btn btn--ghost btn--small', type: 'button' }, 'Editar mis palabras');
    edit.addEventListener('click', () => {
      const form = myMemoryForm(ctx, memory, { onCancel: () => showCard(true) });
      slot.replaceChildren(form);
      requestAnimationFrame(() => {
        revealIfHidden(form, 'start');
        form.querySelector('textarea')?.focus({ preventScroll: true });
      });
    });
    const card = memoryCard(`Las palabras de ${ctx.state.me.display_name} (tú)`, memory, {
      photoAlt: 'Tu fotografía del encuentro',
      extra: [
        h('p', { class: 'memory__status' }, `Guardado el ${atEnd(formatShortDateTime(memory.updated_at))}`),
        h('div', { class: 'form__actions' }, edit),
      ],
    });
    slot.replaceChildren(card);
    if (focus) {
      requestAnimationFrame(() => {
        edit.focus({ preventScroll: true });
        revealIfHidden(card);
      });
    }
  };
  showCard(focusMemoryAfterRender);
  focusMemoryAfterRender = false;
  return slot;
}

export async function memoriesView(ctx) {
  const { state } = ctx;
  const container = h('div', { class: 'stage memories' });
  const year = limaYear(state.config.celebration_at);

  if (!state.exchange.completed_at || !state.partner) {
    return fill(container,
      pageHeader({ kicker: 'Recuerdo final', title: `Nuestra pequeña Navidad — ${year}` }),
      lockedPanel({
        title: 'Este recuerdo todavía se está escribiendo',
        reason: 'Se abrirá cuando ambos confirmemos, el día del encuentro, que celebramos el intercambio.',
        unlocksWhen: 'los dos confirmen la celebración.',
        action: h('a', { class: 'btn btn--primary', href: '#/encuentro' }, 'Ir a nuestro encuentro'),
      }));
  }

  const exchangeId = state.exchange.id;
  const [myWishes, partnerWishes, selections, predictions, clues, memories] = await Promise.all([
    listWishes(state.me.participant_id),
    listWishes(state.partner.participant_id),
    listSelections(exchangeId),
    listPredictions(exchangeId),
    listExchangeClues(exchangeId),
    listMemories(exchangeId),
  ]);

  const people = {
    [state.me.participant_id]: { ...state.me, wishes: myWishes },
    [state.partner.participant_id]: { ...state.partner, wishes: partnerWishes },
  };
  const order = rolesMeFirst(state).map((role) => state.progress[role].participant_id);
  const other = (id) => order.find((x) => x !== id);
  const selectionBy = (id) => selections.find((s) => s.chooser_participant_id === id);
  const predictionBy = (id) => predictions.find((p) => p.participant_id === id);
  const memoryBy = (id) => memories.find((m) => m.participant_id === id);
  const now = serverNow();
  const releasedBy = (id) => clues
    .filter((c) => c.author_participant_id === id && c.release_at && Date.parse(c.release_at) <= now)
    .sort((a, b) => Date.parse(a.release_at) - Date.parse(b.release_at));

  const choices = order.map((chooserId) => {
    const receiverId = other(chooserId);
    const receiver = people[receiverId];
    const selection = selectionBy(chooserId);
    const wishIndex = receiver.wishes.findIndex((w) => w.id === selection?.wish_id);
    return choiceCard({
      chooser: people[chooserId], receiver, wish: receiver.wishes[wishIndex], wishIndex,
      prediction: predictionBy(receiverId), receiverWishes: receiver.wishes,
    });
  });

  const celebrationDay = state.config.celebration_at ? limaParts(state.config.celebration_at).date : null;
  const art = treeArt(treeModel(state), { label: 'Nuestro árbol, con todas sus luces, adornos y regalos, y la estrella encendida.' });

  return fill(container,
    h('header', { class: 'memories__hero' },
      h('div', { class: 'memories__tree' }, art),
      h('div', { class: 'memories__heading' },
        h('p', { class: 'page-header__kicker' }, 'Recuerdo final'),
        h('h1', { class: 'memories__title' }, `Nuestra pequeña Navidad — ${year}`),
        celebrationDay ? h('p', { class: 'memories__date' }, `Celebrada el ${formatDate(celebrationDay)} de ${year}`) : null,
        h('p', { class: 'memories__edition', lang: 'de' }, state.exchange.edition_label))),

    h('section', { class: 'memories__section', 'aria-labelledby': 'mem-choices' },
      h('h2', { class: 'section-title', id: 'mem-choices' }, 'Lo que elegimos'),
      h('div', { class: 'memories__pair' }, choices)),

    h('section', { class: 'memories__section', 'aria-labelledby': 'mem-letters' },
      h('h2', { class: 'section-title', id: 'mem-letters' }, 'Nuestras cartas'),
      h('div', { class: 'memories__pair' },
        order.map((id) => letterColumn(people[id], people[id].wishes, selectionBy(other(id))?.wish_id)))),

    h('section', { class: 'memories__section', 'aria-labelledby': 'mem-clues' },
      h('h2', { class: 'section-title', id: 'mem-clues' }, 'Las pistas que nos dejamos'),
      h('div', { class: 'memories__pair' }, order.map((id) => cluesColumn(people[id], releasedBy(id))))),

    h('section', { class: 'memories__section', 'aria-labelledby': 'mem-words' },
      h('h2', { class: 'section-title', id: 'mem-words' }, 'Nuestras palabras'),
      h('div', { class: 'memories__pair' },
        myMemory(ctx, memoryBy(state.me.participant_id)),
        partnerMemory(state.partner, memoryBy(state.partner.participant_id)))),

    h('blockquote', { class: 'memories__closing' }, h('p', {}, FINAL_PHRASE)),
    characterNote('Polar', 'Polar guardará este árbol encendido. Copito ya colgó su bolsa y Sapi archivó el expediente con una sonrisa.'));
}

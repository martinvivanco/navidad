/**
 * #/eleccion — Etapa V. Cada participante elige en secreto uno de los
 * tres deseos de su pareja. La elección solo la puede leer su autor (RLS)
 * hasta que ambos confirmen la celebración; el estado compartido solo
 * dice «elegido», «pendiente» o «en revisión».
 */
import { h, fill, textareaField, formAlert, setBusy, toast } from '../ui.js';
import {
  listWishes, getMySelection, confirmSelection, reopenSelection, getMyDetail, setSecretDetail,
} from '../api.js';
import { confirmDialog } from '../dialog.js';
import { playCeremony } from '../effects.js';
import { formatShortDateTime, atEnd } from '../time.js';
import { pageHeader, notice, characterNote, lockedPanel, wishDetails, ROMAN } from './components.js';

function receiverNotice(state) {
  const partnerStatus = state.partner ? state.progress[state.partner.role]?.selection_status : null;
  if (partnerStatus === 'confirmed') return notice('Alguien ha elegido uno de tus deseos.', 'success');
  if (partnerStatus === 'reopened') return notice('Tu pareja está revisando su elección.', 'info');
  return null;
}

function chooser(ctx, wishes, previous) {
  const { state, guard } = ctx;
  const partnerName = state.partner.display_name;
  const alert = formAlert();
  const options = wishes.map((wish, index) => {
    const id = `choice-${wish.id}`;
    const input = h('input', { class: 'choice__input', type: 'radio', name: 'wish', id, value: wish.id });
    return h('li', { class: 'choice' },
      input,
      h('label', { class: 'choice__card', for: id },
        h('span', { class: 'choice__mark', 'aria-hidden': 'true' }),
        wishDetails(wish, { numeral: ROMAN[index], headingLevel: 3, compact: true })));
  });
  const next = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Continuar');
  const form = h('form', { class: 'choose', novalidate: true },
    h('fieldset', { class: 'choose__fieldset' },
      h('legend', { class: 'choose__legend' }, `Elige uno de los deseos de ${partnerName}`),
      alert.el,
      h('ul', { class: 'choices' }, options)),
    h('div', { class: 'stage-actions' },
      h('p', { class: 'stage-actions__hint' }, 'Puedes cambiar de opción libremente hasta confirmar.'),
      next));

  form.addEventListener('change', () => { guard.dirty = true; alert.clear(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const selected = form.querySelector('input[name="wish"]:checked');
    if (!selected) {
      alert.show('Elige uno de los tres deseos para continuar.');
      form.querySelector('input[name="wish"]')?.focus({ preventScroll: true });
      return;
    }
    const wish = wishes.find((w) => w.id === selected.value);
    const done = await confirmDialog({
      title: 'Estás a punto de convertir uno de sus deseos en realidad',
      body: h('div', {},
        h('p', { class: 'dialog__highlight' }, `«${wish.title}»`),
        h('p', {}, `${partnerName} solo sabrá que ya elegiste, nunca cuál de sus deseos.`),
        previous ? h('p', {}, 'Esta elección reemplaza a la que reabriste.') : null),
      confirmLabel: 'Confirmar mi elección',
      onConfirm: () => confirmSelection(state.exchange.id, wish.id),
    });
    if (!done) return;
    guard.dirty = false;
    await playCeremony({
      variant: 'secret',
      title: 'Tu pequeño secreto navideño está protegido',
      message: 'El secreto está a salvo. Ahora comienza la parte más interesante.',
    });
    ctx.refresh({ focus: true });
  });
  return form;
}

/**
 * Etapa VII · «El detalle que no pediste». Marca y nota privadas: la RLS
 * solo permite leerlas a su autor, también después del encuentro.
 */
function detailSection(ctx, detail) {
  const { state, guard } = ctx;
  const completed = Boolean(state.exchange.completed_at);
  const prepared = h('input', { class: 'check__input', type: 'checkbox', id: 'detail-prepared', name: 'prepared', disabled: completed });
  prepared.checked = Boolean(detail?.prepared_at);
  const note = textareaField({
    label: 'Nota privada (opcional)', name: 'detail-note', maxlength: 500, rows: 3, value: detail?.private_note ?? '',
    hint: 'Solo tú la verás, también después del encuentro. Por ejemplo, dónde lo guardaste o qué quieres decir al entregarlo.',
  });
  note.input.disabled = completed;
  const status = h('p', { class: 'detail__status', role: 'status' });
  const showStatus = (at) => {
    status.textContent = at ? `Marcado como preparado el ${atEnd(formatShortDateTime(at))}` : 'Todavía sin preparar.';
  };
  showStatus(detail?.prepared_at);
  const alert = formAlert();
  const save = h('button', { class: 'btn btn--primary', type: 'submit', hidden: completed }, 'Guardar en privado');
  const form = h('form', { class: 'detail paper', novalidate: true, 'aria-labelledby': 'detail-title' },
    h('p', { class: 'detail__kicker' }, 'Etapa VII · Opcional y privado'),
    h('h2', { class: 'detail__title', id: 'detail-title' }, 'El detalle que no pediste'),
    h('p', { class: 'detail__quote' }, 'Hay cosas que no escribimos en nuestras listas, pero que alguien que nos conoce bien puede descubrir.'),
    h('p', {}, 'Es completamente opcional y no implica ningún gasto: puede ser una nota escrita a mano, un recuerdo compartido o un pequeño gesto. Nadie más sabrá si lo preparaste.'),
    h('div', { class: 'check' }, prepared, h('label', { class: 'check__label', for: 'detail-prepared' }, 'Tengo preparado un detalle para el encuentro')),
    note.wrapper, status, alert.el,
    h('div', { class: 'form__actions' }, save));

  form.addEventListener('input', () => { guard.dirty = true; alert.clear(); });
  form.addEventListener('change', () => { guard.dirty = true; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (completed) return;
    setBusy(save, true, 'Guardando…');
    try {
      await setSecretDetail(state.exchange.id, prepared.checked, note.input.value.trim());
      guard.dirty = false;
      const fresh = await getMyDetail(state.me.participant_id).catch(() => null);
      showStatus(fresh?.prepared_at ?? (prepared.checked ? new Date().toISOString() : null));
      toast('Guardado en privado. Sapi no inspeccionará este cajón.');
    } catch (error) {
      alert.show(error.message);
    } finally {
      setBusy(save, false);
    }
  });
  return form;
}

function protectedSecret(ctx, wishes, selection) {
  const { state } = ctx;
  const completed = Boolean(state.exchange.completed_at);
  const chosenIndex = wishes.findIndex((w) => w.id === selection.wish_id);
  const chosen = wishes[chosenIndex];

  const reason = textareaField({
    label: '¿Qué ocurrió? (opcional)', name: 'reopen-reason', maxlength: 300, rows: 2,
    hint: 'Solo lo verás tú. Por ejemplo: «está agotado en todas las tiendas».',
  });
  const reopen = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Reabrir mi elección');
  const alert = formAlert();
  reopen.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Reabrir tu elección',
      body: h('div', {},
        h('p', {}, 'Podrás elegir de nuevo entre sus tres deseos.'),
        h('p', {}, `${state.partner.display_name} solo verá que tu elección está «en revisión»; nunca sabrá cuál era la anterior ni cuál será la nueva.`)),
      confirmLabel: 'Reabrir',
      onConfirm: () => reopenSelection(state.exchange.id, reason.input.value.trim()),
    });
    if (!ok) return;
    toast('Tu elección está abierta de nuevo.');
    ctx.refresh({ focus: true });
  });

  return [
    h('section', { class: 'secret paper', 'aria-labelledby': 'secret-title' },
      h('p', { class: 'secret__kicker' }, 'Solo tú puedes ver esto'),
      h('h2', { class: 'secret__title', id: 'secret-title' }, 'Tu pequeño secreto navideño está protegido'),
      h('p', { class: 'secret__meta' }, `Confirmado el ${atEnd(formatShortDateTime(selection.confirmed_at))}`),
      chosen
        ? wishDetails(chosen, { numeral: ROMAN[chosenIndex], headingLevel: 3 })
        : notice('No pudimos cargar el detalle del deseo elegido. Recarga la página.', 'warning')),
    completed
      ? characterNote('Sapi', 'Expediente desclasificado: el secreto ya se descubrió frente a frente.')
      : characterNote('Sapi', 'Expediente clasificado. Los intentos de espionaje serán registrados en la imaginación de este inspector.'),
    completed ? null : h('details', { class: 'reopen paper' },
      h('summary', {}, '¿Surgió un problema de disponibilidad?'),
      h('div', { class: 'form' },
        h('p', {}, 'Si el regalo ya no está disponible, puedes reabrir tu elección y escoger otro de sus deseos.'),
        alert.el, reason.wrapper, reopen)),
  ];
}

export async function selectionView(ctx) {
  const { state } = ctx;
  const container = h('div', { class: 'stage' });
  const header = pageHeader({
    kicker: 'Etapa V · Elección secreta',
    title: 'Mi elección secreta',
    lead: 'Escoge uno de los tres deseos de tu pareja. Será tu secreto hasta el día del encuentro.',
  });

  if (!state.exchange.letters_revealed_at || !state.partner) {
    return fill(container, header, lockedPanel({
      title: 'Todavía falta escribir la siguiente página de nuestra historia',
      reason: 'Para elegir necesitas conocer sus deseos, y estos siguen en un sobre cerrado.',
      unlocksWhen: 'ambas cartas estén selladas.',
      action: h('a', { class: 'btn btn--primary', href: '#/mi-carta' }, 'Ir a mi carta'),
    }));
  }

  const [wishes, selection, detail] = await Promise.all([
    listWishes(state.partner.participant_id),
    getMySelection(state.me.participant_id),
    getMyDetail(state.me.participant_id),
  ]);

  if (selection?.status === 'confirmed') {
    return fill(container, header, receiverNotice(state), protectedSecret(ctx, wishes, selection), detailSection(ctx, detail));
  }

  return fill(container,
    header,
    receiverNotice(state),
    selection?.status === 'reopened'
      ? notice(`Reabriste tu elección. ${state.partner.display_name} solo ve que está en revisión.`, 'info')
      : characterNote('Sapi', 'Sapi recuerda que nadie más puede ver lo que elijas aquí. Ni siquiera él, aunque lo intente.'),
    chooser(ctx, wishes, selection),
    detailSection(ctx, detail));
}

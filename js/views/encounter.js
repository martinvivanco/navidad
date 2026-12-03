/**
 * #/encuentro — Etapa VIII. Fecha y cuenta regresiva (hora del servidor,
 * Lima), estado compartible de la preparación, predicción privada y
 * confirmación bilateral de la celebración.
 *
 * La predicción solo la lee su autor hasta completar el intercambio (RLS).
 * La confirmación exige, en el servidor: acuerdo confirmado, dos
 * elecciones confirmadas y que sea el día del encuentro en Lima.
 */
import { h, fill, textareaField, formAlert, setBusy, toast, formatPEN } from '../ui.js';
import {
  listWishes, getMyPrediction, savePrediction, confirmCelebration, withdrawCelebration,
} from '../api.js';
import { confirmDialog } from '../dialog.js';
import { formatDateTime, formatDate, formatShortDateTime, limaParts, serverNow, atEnd } from '../time.js';
import {
  pageHeader, notice, characterNote, checklist, personCard, rolesMeFirst, ROMAN,
} from './components.js';
import { countdown } from './countdown.js';

function bothChose(state) {
  const roles = Object.keys(state.progress);
  return roles.length === 2 && roles.every((r) => state.progress[r].selection_status === 'confirmed');
}

function meetingCard(state) {
  const c = state.config;
  const completed = Boolean(state.exchange.completed_at);
  if (!c.celebration_at) {
    return notice('Todavía no hemos acordado la fecha del encuentro.', 'info',
      h('a', { href: '#/acuerdo' }, 'Proponer el acuerdo'));
  }
  const details = [
    ['Presupuesto por regalo', c.budget_max != null ? formatPEN(c.budget_max) : null],
    ['Regalos listos idealmente el', c.gifts_deadline ? formatDate(c.gifts_deadline) : null],
  ].filter(([, v]) => v);
  return h('section', { class: 'meeting paper', 'aria-labelledby': 'meeting-title' },
    h('p', { class: 'meeting__kicker' }, completed ? 'Nos encontramos el' : 'Nos encontraremos el'),
    h('h2', { class: 'meeting__title', id: 'meeting-title' }, formatDateTime(c.celebration_at)),
    completed ? null : countdown(c.celebration_at, { arrivedText: 'Llegó la hora del encuentro.' }),
    completed ? null : h('p', { class: 'meeting__hint' }, 'Hora de Lima, según el reloj del servidor.'),
    details.length ? h('dl', { class: 'meeting__details' }, details.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
    c.description ? h('p', { class: 'meeting__description' }, c.description) : null,
    h('a', { class: 'link-btn', href: '#/acuerdo' }, 'Ver nuestro acuerdo'));
}

function predictionSection(ctx, wishes, prediction) {
  const { state, guard } = ctx;
  const completed = Boolean(state.exchange.completed_at);
  const alert = formAlert();
  const status = h('p', { class: 'prediction__status', role: 'status' },
    prediction ? `Guardada el ${atEnd(formatShortDateTime(prediction.updated_at))}` : 'Todavía no has guardado tu predicción.');

  const option = (value, label, index) => {
    const id = `prediction-${value || 'none'}`;
    const input = h('input', { class: 'choice__input', type: 'radio', name: 'prediction', id, value, disabled: completed });
    input.checked = prediction ? (prediction.predicted_wish_id ?? '') === value : false;
    return h('li', { class: 'choice choice--compact' },
      input,
      h('label', { class: 'choice__card', for: id },
        h('span', { class: 'choice__mark', 'aria-hidden': 'true' }),
        h('span', { class: 'choice__text' },
          index != null ? h('span', { class: 'choice__numeral', 'aria-hidden': 'true' }, `${ROMAN[index]} · `) : null,
          label)));
  };
  const note = textareaField({
    label: '¿Por qué lo crees? (opcional)', name: 'prediction-note', maxlength: 500, rows: 2, value: prediction?.note ?? '',
  });
  note.input.disabled = completed;
  const save = h('button', { class: 'btn btn--primary', type: 'submit', hidden: completed }, prediction ? 'Actualizar mi predicción' : 'Guardar mi predicción');

  const form = h('form', { class: 'prediction paper', novalidate: true, 'aria-labelledby': 'prediction-title' },
    h('p', { class: 'prediction__kicker' }, 'Solo para ti, hasta el final'),
    h('h2', { class: 'prediction__title', id: 'prediction-title' }, '¿Qué deseo crees que recibirás?'),
    h('p', {}, 'Elige uno de tus tres deseos o prefiere no adivinar. Aparecerá en nuestro recuerdo cuando ambos confirmemos la celebración. No hay puntos ni ganadores: es solo para sonreír después.'),
    h('fieldset', { class: 'choose__fieldset' },
      h('legend', { class: 'visually-hidden' }, 'Tu predicción'),
      h('ul', { class: 'choices choices--list' },
        wishes.map((w, i) => option(w.id, w.title || 'Deseo sin nombre', i)),
        option('', 'Prefiero no adivinar'))),
    note.wrapper, status, alert.el,
    h('div', { class: 'form__actions' }, save));

  form.addEventListener('input', () => { guard.dirty = true; alert.clear(); });
  form.addEventListener('change', () => { guard.dirty = true; alert.clear(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (completed) return;
    const selected = form.querySelector('input[name="prediction"]:checked');
    if (!selected) {
      alert.show('Elige un deseo o «Prefiero no adivinar».');
      form.querySelector('input[name="prediction"]')?.focus({ preventScroll: true });
      return;
    }
    setBusy(save, true, 'Guardando…');
    try {
      await savePrediction(state.exchange.id, selected.value || null, note.input.value.trim());
      guard.dirty = false;
      status.textContent = `Guardada el ${atEnd(formatShortDateTime(serverNow()))}`;
      save.dataset.label = 'Actualizar mi predicción';
      toast('Predicción guardada. Solo tú puedes verla por ahora.');
    } catch (error) {
      alert.show(error.message);
    } finally {
      setBusy(save, false);
    }
  });
  return form;
}

function celebrationSection(ctx) {
  const { state } = ctx;
  const c = state.config;
  const meProgress = state.progress[state.me.role];
  const partnerProgress = state.partner ? state.progress[state.partner.role] : null;
  const partnerName = state.partner?.display_name ?? 'tu pareja';
  const open = Boolean(state.exchange.celebration_open);
  const day = c.celebration_at ? limaParts(c.celebration_at).date : null;
  const requirements = [
    [Boolean(c.confirmed_at), 'Acuerdo confirmado por ambos'],
    [bothChose(state), 'Los dos regalos elegidos en secreto'],
    [open, day ? `Es el día del encuentro (${formatDate(day)})` : 'Hay una fecha de encuentro acordada'],
  ];
  const ready = requirements.every(([ok]) => ok);
  const parts = [
    h('h2', { class: 'celebrate__title', id: 'celebrate-title' }, 'Confirmar la celebración'),
    h('p', {}, 'Cuando se hayan entregado los regalos frente a frente, cada uno confirma aquí. Con las dos confirmaciones se abrirá nuestro recuerdo: las elecciones, las predicciones y todo lo que vivimos.'),
    checklist(requirements, 'Requisitos para confirmar'),
  ];

  if (meProgress?.celebration_confirmed_at) {
    const withdraw = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Retirar mi confirmación');
    withdraw.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Retirar tu confirmación',
        body: h('p', {}, `Podrás volver a confirmar más tarde. ${partnerName} verá que todavía falta tu confirmación.`),
        confirmLabel: 'Retirar',
        onConfirm: () => withdrawCelebration(state.exchange.id),
      });
      if (!ok) return;
      toast('Retiraste tu confirmación.');
      ctx.refresh({ focus: true });
    });
    parts.push(notice(`Confirmaste la celebración el ${atEnd(formatShortDateTime(meProgress.celebration_confirmed_at))} Falta ${partnerName}.`, 'success'));
    parts.push(h('div', { class: 'form__actions' }, withdraw));
  } else {
    if (partnerProgress?.celebration_confirmed_at) {
      parts.push(notice(`${partnerName} ya confirmó. Solo faltas tú.`, 'info'));
    }
    if (ready) {
      const confirm = h('button', { class: 'btn btn--gold btn--block', type: 'button' }, 'Confirmar que celebramos');
      confirm.addEventListener('click', async () => {
        const result = await confirmDialog({
          title: 'Confirmar nuestra celebración',
          body: h('div', {},
            h('p', {}, 'Confírmalo cuando ya se hayan entregado los regalos frente a frente.'),
            h('p', {}, 'Con las dos confirmaciones se revelarán las elecciones y las predicciones, y el intercambio quedará guardado como recuerdo. Después solo podrá editarse el recuerdo.')),
          confirmLabel: 'Sí, lo celebramos',
          onConfirm: () => confirmCelebration(state.exchange.id),
        });
        if (!result) return;
        if (result.completed) {
          ctx.navigate('/recuerdo');
        } else {
          toast(`Confirmado. Cuando ${partnerName} confirme, se abrirá nuestro recuerdo.`);
          ctx.refresh({ focus: true });
        }
      });
      parts.push(confirm);
    } else if (!open && day) {
      parts.push(h('p', { class: 'celebrate__locked' }, `La confirmación se habilitará el ${formatDate(day)}, desde las 00:00 (hora de Lima).`));
    }
  }
  return h('section', { class: 'celebrate paper', 'aria-labelledby': 'celebrate-title' }, parts);
}

export async function encounterView(ctx) {
  const { state } = ctx;
  const completed = Boolean(state.exchange.completed_at);
  const revealed = Boolean(state.exchange.letters_revealed_at) && Boolean(state.partner);
  const container = h('div', { class: 'stage' });
  const header = pageHeader({
    kicker: 'Etapa VIII · Nuestro encuentro',
    title: 'Nuestro encuentro',
    lead: 'Hay secretos que merecen descubrirse frente a frente.',
  });

  const [wishes, prediction] = revealed
    ? await Promise.all([listWishes(state.me.participant_id), getMyPrediction(state.me.participant_id)])
    : [[], null];

  const c = state.config;
  const pendingAgreement = !completed && c.version > 0 && !c.confirmed_at;

  return fill(container,
    header,
    completed
      ? h('section', { class: 'final-banner paper', 'aria-labelledby': 'final-banner-title' },
        h('h2', { class: 'final-banner__title', id: 'final-banner-title' }, 'Nuestra pequeña Navidad ya se celebró'),
        h('p', {}, 'Las elecciones y las predicciones ya pueden verse. Todo quedó guardado en nuestro recuerdo.'),
        h('a', { class: 'btn btn--primary', href: '#/recuerdo' }, 'Abrir nuestro recuerdo'))
      : null,
    pendingAgreement
      ? notice('El acuerdo tiene un cambio pendiente de confirmar.', 'warning', h('a', { href: '#/acuerdo' }, 'Revisar el acuerdo'))
      : null,
    meetingCard(state),
    completed ? null : celebrationSection(ctx),
    revealed ? predictionSection(ctx, wishes, prediction) : null,
    h('section', { class: 'panel', 'aria-labelledby': 'prep-title' },
      h('p', { class: 'panel__kicker' }, 'Lo que puede compartirse'),
      h('h2', { class: 'panel__title', id: 'prep-title' }, 'Cómo va la preparación'),
      h('div', { class: 'people' }, rolesMeFirst(state).map((role) => personCard(state.progress[role])))),
    completed
      ? characterNote('Polar', 'Algunos regalos terminan cuando se abre el envoltorio. Otros apenas comienzan a convertirse en recuerdos.')
      : characterNote('Polar', state.exchange.celebration_open
        ? 'Hoy es el día. Polar ya enderezó la estrella.'
        : 'Polar cuenta los días. Dice que la espera también es parte del regalo.'));
}

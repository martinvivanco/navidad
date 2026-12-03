/**
 * #/acuerdo — Etapa I. Una persona propone fecha y presupuesto; la otra
 * confirma o sugiere un cambio. Cualquier cambio invalida las
 * confirmaciones anteriores (lo garantiza el servidor con config_version).
 */
import { h, fill, field, formAlert, setBusy, toast, formatPEN } from '../ui.js';
import { proposeConfiguration, confirmConfiguration } from '../api.js';
import { confirmDialog } from '../dialog.js';
import { limaParts, limaIso, todayLima, formatDateTime, formatDate, formatShortDateTime, atEnd } from '../time.js';
import { pageHeader, notice, characterNote } from './components.js';

function nameOf(state, role) {
  return state.progress[role]?.display_name ?? (role === state.me.role ? state.me.display_name : 'tu pareja');
}

function proposalCard(state) {
  const c = state.config;
  const rows = [
    ['Celebración', formatDateTime(c.celebration_at)],
    ['Presupuesto máximo por regalo', formatPEN(c.budget_max)],
    ['Fecha límite para escribir los deseos', c.wishes_deadline ? formatDate(c.wishes_deadline) : 'Sin fecha límite'],
    ['Fecha sugerida para tener los regalos', c.gifts_deadline ? formatDate(c.gifts_deadline) : 'Sin fecha sugerida'],
  ];
  const confirmations = Object.entries(state.progress).map(([, p]) =>
    h('li', { 'data-ok': String(Boolean(p.config_confirmed)) },
      `${p.display_name}${p.is_me ? ' (tú)' : ''}: ${p.config_confirmed ? 'confirmado' : 'pendiente de confirmar'}`));

  return h('section', { class: 'agreement paper', 'aria-labelledby': 'agreement-title' },
    h('h2', { class: 'agreement__title', id: 'agreement-title' }, c.confirmed_at ? 'Acuerdo vigente' : 'Propuesta actual'),
    h('dl', { class: 'agreement__list' }, rows.flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)])),
    c.description ? h('div', { class: 'agreement__description' },
      h('p', { class: 'agreement__label' }, 'Descripción del intercambio'),
      h('p', {}, c.description)) : null,
    h('p', { class: 'agreement__note' },
      'El presupuesto es un límite acordado, no una obligación de gastar esa cantidad.'),
    h('p', { class: 'agreement__meta' },
      `Propuesta de ${nameOf(state, c.proposed_by_role)} · ${formatShortDateTime(c.proposed_at)} · versión ${c.version}`),
    h('ul', { class: 'checklist checklist--paper', 'aria-label': 'Confirmaciones' }, confirmations),
  );
}

function proposalForm(ctx, { onCancel }) {
  const { state, guard } = ctx;
  const c = state.config;
  const current = c.celebration_at ? limaParts(c.celebration_at) : null;
  const locked = c.budget_locked;
  const today = todayLima();

  const date = field({ label: 'Fecha de la celebración', type: 'date', name: 'celebration-date', value: current?.date ?? '' });
  const time = field({ label: 'Hora (Lima)', type: 'time', name: 'celebration-time', value: current?.time ?? '20:00' });
  const budget = field({
    label: 'Presupuesto máximo por regalo (S/)', type: 'number', name: 'budget', inputmode: 'decimal',
    value: c.budget_max ?? '',
    hint: locked ? 'Fijo: ya hay una carta sellada.' : 'Es un límite, no una cantidad que haya que gastar.',
  });
  const wishesDeadline = field({
    label: 'Fecha límite para escribir los deseos', type: 'date', name: 'wishes-deadline', required: false,
    value: c.wishes_deadline ?? '', hint: locked ? 'Fija: ya hay una carta sellada.' : 'Opcional.',
  });
  const giftsDeadline = field({
    label: 'Fecha sugerida para tener los regalos', type: 'date', name: 'gifts-deadline', required: false,
    value: c.gifts_deadline ?? '', hint: 'Opcional.',
  });
  const description = h('textarea', {
    class: 'field__input field__textarea', id: 'f-description', name: 'description', maxlength: '1000', rows: '3',
  });
  description.value = c.description ?? '';

  date.input.min = today;
  for (const f of [wishesDeadline, giftsDeadline]) f.input.min = today;
  budget.input.min = '1';
  budget.input.max = '100000';
  budget.input.step = '0.01';
  if (locked) {
    budget.input.disabled = true;
    wishesDeadline.input.disabled = true;
  }

  const alert = formAlert();
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, c.version > 0 ? 'Enviar la nueva propuesta' : 'Enviar propuesta');
  const cancel = onCancel ? h('button', { class: 'btn btn--ghost', type: 'button', onClick: onCancel }, 'Cancelar') : null;

  const form = h('form', { class: 'form stage-form paper', novalidate: true, 'aria-labelledby': 'proposal-title' },
    h('h2', { class: 'stage-form__title', id: 'proposal-title' }, c.version > 0 ? 'Sugerir un cambio' : 'Proponer fecha y presupuesto'),
    alert.el,
    h('div', { class: 'form__row' }, date.wrapper, time.wrapper),
    budget.wrapper,
    h('div', { class: 'form__row' }, wishesDeadline.wrapper, giftsDeadline.wrapper),
    h('div', { class: 'field' },
      h('label', { class: 'field__label', for: 'f-description' }, 'Descripción del intercambio (opcional)'),
      h('p', { class: 'field__hint', id: 'f-description-hint' }, 'Lugar, plan o cualquier detalle que quieras acordar.'),
      description),
    h('div', { class: 'form__actions' }, cancel, submit),
  );
  description.setAttribute('aria-describedby', 'f-description-hint');
  form.addEventListener('input', () => { guard.dirty = true; });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alert.clear();
    const errors = [];
    const celebrationIso = date.input.value && time.input.value ? limaIso(date.input.value, time.input.value) : null;
    if (!celebrationIso) { date.setError('Elige la fecha y la hora.'); errors.push(date.input); }
    else if (Date.parse(celebrationIso) <= Date.now()) { date.setError('La celebración debe ser en el futuro.'); errors.push(date.input); }

    const budgetText = String(budget.input.value).trim().replace(',', '.');
    const budgetValue = Number(budgetText);
    if (!locked && (!/^\d{1,6}(\.\d{1,2})?$/.test(budgetText) || !(budgetValue > 0) || budgetValue > 100000)) {
      budget.setError('Escribe un monto en soles mayor que 0, con hasta dos decimales.');
      errors.push(budget.input);
    }
    const celebrationDay = date.input.value;
    for (const [f, label] of [[wishesDeadline, 'deseos'], [giftsDeadline, 'regalos']]) {
      const v = f.input.value;
      if (v && !f.input.disabled && (v < today || (celebrationDay && v > celebrationDay))) {
        f.setError(`La fecha de ${label} debe estar entre hoy y el día de la celebración.`);
        errors.push(f.input);
      }
    }
    if (errors.length) { errors[0].focus(); return; }

    const values = {
      celebrationAt: celebrationIso,
      budget: locked ? c.budget_max : budgetValue,
      wishesDeadline: locked ? c.wishes_deadline : wishesDeadline.input.value,
      giftsDeadline: giftsDeadline.input.value,
      description: description.value.trim(),
    };

    const anyConfirmed = Object.values(state.progress).some((p) => p.config_confirmed);
    if (c.version > 0 && anyConfirmed) {
      const ok = await confirmDialog({
        title: 'Modificar la propuesta',
        body: h('p', {}, `Al enviar este cambio, las confirmaciones anteriores dejarán de valer y ${state.partner?.display_name ?? 'tu pareja'} tendrá que confirmar de nuevo.`),
        confirmLabel: 'Enviar el cambio',
      });
      if (!ok) return;
    }

    setBusy(submit, true, 'Enviando…');
    try {
      await proposeConfiguration(state.exchange.id, values);
      guard.dirty = false;
      toast(`Propuesta enviada. ${state.partner?.display_name ?? 'Tu pareja'} podrá confirmarla o sugerir un cambio.`);
      await ctx.refresh({ focus: true });
    } catch (error) {
      alert.show(error.message);
      setBusy(submit, false);
      if (error.code === 'config_fields_locked' || error.code === 'celebration_in_progress') ctx.refresh();
    }
  });

  return form;
}

export function configurationView(ctx) {
  const { state } = ctx;
  const c = state.config;
  const me = state.progress[state.me.role];
  const partnerName = state.partner?.display_name ?? 'tu pareja';
  const hasProposal = c.version > 0;
  const container = h('div', { class: 'stage' });

  const header = pageHeader({
    kicker: 'Etapa I · Preparación del intercambio',
    title: 'Nuestro acuerdo',
    lead: 'Antes de escribir los deseos, acordemos cuándo nos encontraremos y cuál será el límite de cada regalo.',
  });

  const render = (showForm) => {
    const parts = [header];
    if (!state.partner) parts.push(notice('Tu pareja todavía no está registrada en esta experiencia; podrá confirmar cuando lo esté.', 'warning'));

    if (!hasProposal) {
      parts.push(characterNote('Polar', 'Polar considera que nuestro árbol espera una fecha y un presupuesto para empezar a brillar.'));
      parts.push(proposalForm(ctx, {}));
      fill(container, parts);
      return container;
    }

    parts.push(proposalCard(state));

    if (c.confirmed_at) {
      parts.push(notice(`Acuerdo confirmado por ambos el ${atEnd(formatShortDateTime(c.confirmed_at))} Ya se pueden sellar las cartas.`, 'success'));
    } else if (me?.config_confirmed) {
      parts.push(notice(`Has confirmado esta versión. Falta que ${partnerName} la confirme.`, 'info'));
    } else {
      parts.push(notice(`${nameOf(state, c.proposed_by_role)} propuso este acuerdo. Si te parece bien, confírmalo; si no, sugiere un cambio.`, 'info'));
    }
    if (!c.editable) {
      parts.push(notice('La celebración ya empezó a confirmarse, así que el acuerdo no puede cambiar.', 'info'));
    }

    const actions = h('div', { class: 'stage-actions' });
    if (c.editable && !me?.config_confirmed) {
      const confirmButton = h('button', { class: 'btn btn--primary', type: 'button' }, 'Confirmar este acuerdo');
      confirmButton.addEventListener('click', async () => {
        const done = await confirmDialog({
          title: 'Confirmar el acuerdo',
          body: h('div', {},
            h('p', {}, `Celebración: ${atEnd(formatDateTime(c.celebration_at))}`),
            h('p', {}, `Presupuesto máximo: ${formatPEN(c.budget_max)} por regalo.`)),
          confirmLabel: 'Confirmar',
          onConfirm: () => confirmConfiguration(state.exchange.id, c.version),
        });
        if (!done) return;
        toast(done.confirmed_by_both
          ? 'Acuerdo confirmado por ambos. Polar enciende las primeras luces del árbol.'
          : 'Confirmación guardada.');
        ctx.refresh({ focus: true });
      });
      actions.append(confirmButton);
    }
    if (c.editable && !showForm) {
      const change = h('button', { class: 'btn btn--ghost', type: 'button' },
        me?.config_confirmed && !c.confirmed_at && c.proposed_by_role === state.me.role ? 'Modificar mi propuesta' : 'Sugerir un cambio');
      change.addEventListener('click', () => render(true));
      actions.append(change);
    }
    if (actions.childElementCount) parts.push(actions);
    if (showForm) {
      const form = proposalForm(ctx, { onCancel: () => { ctx.guard.dirty = false; render(false); } });
      parts.push(form);
      requestAnimationFrame(() => form.querySelector('input:not([disabled])')?.focus());
    }
    fill(container, parts);
    return container;
  };

  render(false);
  return container;
}

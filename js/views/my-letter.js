/**
 * #/mi-carta — Etapas II y III: escribir tres deseos y sellar la carta.
 *
 * - Los tres deseos son igualmente válidos: el orden es solo visual.
 * - Mientras se escribe, el texto se guarda también en este dispositivo
 *   (borrador local), para no perderlo si falla la conexión o se recarga.
 * - Las reglas (máximo tres, edición bloqueada tras sellar, presupuesto,
 *   acuerdo confirmado) las impone el servidor; aquí solo se anticipan.
 */
import { h, fill, field, textareaField, formAlert, setBusy, toast, formatPEN, revealIfHidden } from '../ui.js';
import { listWishes, saveWish, deleteWish, reorderWishes, sealLetter, unsealLetter } from '../api.js';
import { prepareImage, uploadImage, removeImage, privateImage } from '../images.js';
import { confirmDialog } from '../dialog.js';
import { playCeremony } from '../effects.js';
import { icon } from '../icons.js';
import { formatShortDateTime, formatDate } from '../time.js';
import { pageHeader, notice, characterNote, checklist, wishDetails, ROMAN } from './components.js';

const FIELDS = ['title', 'reason', 'reference_url', 'approx_price', 'color', 'size_label', 'model', 'notes'];
const OPTIONAL_FIELDS = ['reference_url', 'approx_price', 'color', 'size_label', 'model', 'notes'];

const isComplete = (wish) => Boolean(wish.title && wish.reason);
const isOverBudget = (price, budget) =>
  budget != null && price !== '' && price != null && Number(String(price).replace(',', '.')) > Number(budget);

// ---------------------------------------------------------------------
// Borradores locales
// ---------------------------------------------------------------------
const draftKey = (state, wishId) =>
  `el-arte-de-desear.draft.${state.exchange.id}.${state.me.participant_id}.${wishId ?? 'nuevo'}`;

function readDraft(state, wishId) {
  try { return JSON.parse(localStorage.getItem(draftKey(state, wishId))); } catch { return null; }
}
function writeDraft(state, wishId, values) {
  try { localStorage.setItem(draftKey(state, wishId), JSON.stringify(values)); } catch { /* almacenamiento no disponible */ }
}
function clearDraft(state, wishId) {
  try { localStorage.removeItem(draftKey(state, wishId)); } catch { /* sin efecto */ }
}
function differsFromSaved(draft, wish) {
  return Boolean(draft) && FIELDS.some((f) => String(draft[f] ?? '') !== String(wish?.[f] ?? ''));
}

/** Acepta «tienda.com/x» y lo convierte en https://; rechaza otros protocolos. */
function normalizeUrl(value) {
  const v = value.trim();
  if (!v) return { value: '' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) {
    return /^[^\s/]+\.[^\s/]+/.test(v) ? { value: `https://${v}` } : { error: 'Ese enlace no parece válido.' };
  }
  if (!/^https:\/\/[^\s<>"]+$/i.test(v)) return { error: 'El enlace debe empezar por https:// (conexión segura).' };
  return { value: v };
}

// ---------------------------------------------------------------------
// Editor de un deseo
// ---------------------------------------------------------------------
function wishEditor(ctx, { wish, numeral, onDone, onCancel }) {
  const { state, guard } = ctx;
  const wishId = wish?.id ?? null;
  const budget = state.config.budget_max;
  const draft = readDraft(state, wishId);
  const restored = differsFromSaved(draft, wish);
  const initial = Object.fromEntries(FIELDS.map((f) => [f, String((restored ? draft[f] : wish?.[f]) ?? '')]));

  const title = field({ label: 'Nombre del regalo', name: 'title', value: initial.title });
  title.input.maxLength = 120;
  const reason = textareaField({
    label: '¿Por qué te gustaría recibirlo?', name: 'reason', value: initial.reason, rows: 5,
    hint: 'Cuéntalo para que te conozca un poco más. Por ejemplo: «porque llevo tiempo queriendo descubrir esa historia y me gustaría dedicarle algunas tardes tranquilas».',
  });
  const url = field({ label: 'Enlace de referencia', name: 'reference_url', type: 'url', inputmode: 'url', required: false, value: initial.reference_url, hint: 'Opcional. Una tienda o una página donde verlo.' });
  const price = field({ label: 'Precio aproximado (S/)', name: 'approx_price', inputmode: 'decimal', required: false, value: initial.approx_price, hint: budget != null ? `Opcional. Presupuesto acordado: ${formatPEN(budget)}.` : 'Opcional y orientativo.' });
  const color = field({ label: 'Color', name: 'color', required: false, value: initial.color });
  const size = field({ label: 'Talla o tamaño', name: 'size_label', required: false, value: initial.size_label });
  const model = field({ label: 'Modelo', name: 'model', required: false, value: initial.model });
  const notes = textareaField({ label: 'Observaciones', name: 'notes', value: initial.notes, rows: 3 });
  color.input.maxLength = 60; size.input.maxLength = 60; model.input.maxLength = 120;

  const budgetWarning = h('p', { class: 'field__warning', role: 'status' });
  const updateBudgetWarning = () => {
    budgetWarning.textContent = isOverBudget(price.input.value, budget)
      ? `Supera el presupuesto acordado (${formatPEN(budget)}). Puedes guardarlo como borrador, pero tendrás que corregirlo antes de sellar.`
      : '';
  };
  price.wrapper.append(budgetWarning);
  updateBudgetWarning();

  // --- Fotografía ------------------------------------------------------
  const photo = { current: wish?.image_path ?? null, pending: null, removed: false };
  const photoBox = h('div', { class: 'photo-field__preview' });
  const photoStatus = h('p', { class: 'field__hint', role: 'status' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
  const pick = h('button', { class: 'btn btn--ghost btn--small', type: 'button' }, icon('image', { size: 18 }), 'Añadir fotografía');
  const removePhoto = h('button', { class: 'btn btn--ghost btn--small', type: 'button' }, 'Quitar fotografía');
  pick.addEventListener('click', () => fileInput.click());
  removePhoto.addEventListener('click', () => {
    if (photo.pending) URL.revokeObjectURL(photo.pending.previewUrl);
    photo.pending = null;
    photo.removed = Boolean(photo.current);
    guard.dirty = true;
    renderPhoto();
    photoStatus.textContent = 'Fotografía quitada. Se aplicará al guardar.';
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    photoStatus.textContent = 'Optimizando la imagen…';
    pick.disabled = true;
    try {
      const prepared = await prepareImage(file);
      if (photo.pending) URL.revokeObjectURL(photo.pending.previewUrl);
      photo.pending = prepared;
      photo.removed = false;
      guard.dirty = true;
      photoStatus.textContent = `Imagen lista (${Math.round(prepared.blob.size / 1024)} KB). Se subirá al guardar.`;
      renderPhoto();
    } catch (error) {
      photoStatus.textContent = error.message;
    } finally {
      pick.disabled = false;
    }
  });
  function renderPhoto() {
    let preview = null;
    if (photo.pending) {
      preview = h('figure', { class: 'private-image' }, h('img', { class: 'private-image__img', src: photo.pending.previewUrl, alt: 'Vista previa de la fotografía elegida' }));
    } else if (photo.current && !photo.removed) {
      preview = privateImage(photo.current, 'Fotografía de referencia actual');
    }
    pick.lastChild.textContent = preview ? 'Cambiar fotografía' : 'Añadir fotografía';
    photoBox.replaceChildren(...(preview ? [preview] : []));
    removePhoto.hidden = !preview;
  }
  renderPhoto();
  const photoField = h('div', { class: 'field photo-field' },
    h('p', { class: 'field__label' }, 'Fotografía de referencia'),
    h('p', { class: 'field__hint' }, 'Opcional. Se guarda de forma privada y solo la verá tu pareja cuando se abran las cartas.'),
    photoBox, h('div', { class: 'photo-field__actions' }, pick, removePhoto), photoStatus, fileInput);

  // --- Formulario --------------------------------------------------------
  const alert = formAlert();
  const save = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Guardar');
  const cancel = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Cancelar');
  const hasOptional = OPTIONAL_FIELDS.some((f) => initial[f]);
  const details = h('details', { class: 'form__details', open: hasOptional },
    h('summary', {}, 'Detalles opcionales: enlace, precio, color, talla, modelo'),
    h('div', { class: 'form' }, url.wrapper, price.wrapper, h('div', { class: 'form__row' }, color.wrapper, size.wrapper), model.wrapper, notes.wrapper));

  const restoredNotice = restored ? notice('Recuperamos lo que estabas escribiendo en este dispositivo y aún no se había guardado.', 'info',
    h('button', { class: 'link-btn', type: 'button', onClick: () => { clearDraft(state, wishId); guard.dirty = false; onCancel(true); } }, 'Descartar lo recuperado')) : null;

  const form = h('form', { class: 'form stage-form paper', novalidate: true, 'aria-labelledby': 'wish-editor-title' },
    h('h2', { class: 'stage-form__title', id: 'wish-editor-title' }, wish ? `Editar el deseo ${numeral}` : `Escribir el deseo ${numeral}`),
    restoredNotice, alert.el,
    title.wrapper, reason.wrapper, photoField, details,
    h('div', { class: 'form__actions' }, cancel, save));

  const valuesFromForm = () => ({
    title: title.input.value, reason: reason.input.value, reference_url: url.input.value,
    approx_price: price.input.value, color: color.input.value, size_label: size.input.value,
    model: model.input.value, notes: notes.input.value,
  });

  let draftTimer = null;
  form.addEventListener('input', (event) => {
    if (event.target === fileInput) return;
    guard.dirty = true;
    if (event.target === price.input) updateBudgetWarning();
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => writeDraft(state, wishId, valuesFromForm()), 400);
  });

  cancel.addEventListener('click', async () => {
    if (guard.dirty) {
      const discard = await confirmDialog({
        title: '¿Salir sin guardar?',
        body: h('p', {}, 'Los cambios de este deseo se perderán.'),
        cancelLabel: 'Seguir editando',
        confirmLabel: 'Descartar cambios',
      });
      if (!discard) return;
    }
    clearTimeout(draftTimer);
    clearDraft(state, wishId);
    if (photo.pending) URL.revokeObjectURL(photo.pending.previewUrl);
    guard.dirty = false;
    onCancel(false);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alert.clear();
    const values = valuesFromForm();
    const invalid = [];
    if (!values.title.trim()) { title.setError('Escribe el nombre del regalo.'); invalid.push(title.input); }
    const normalizedUrl = normalizeUrl(values.reference_url);
    if (normalizedUrl.error) { url.setError(normalizedUrl.error); invalid.push(url.input); details.open = true; }
    const priceText = values.approx_price.trim().replace(',', '.');
    if (priceText && !/^\d{1,6}(\.\d{1,2})?$/.test(priceText)) {
      price.setError('Escribe un número, con hasta dos decimales.'); invalid.push(price.input); details.open = true;
    }
    if (invalid.length) { invalid[0].focus(); return; }

    setBusy(save, true, 'Guardando…');
    cancel.disabled = true;
    let uploadedPath = null;
    try {
      if (photo.pending) uploadedPath = await uploadImage(state, 'wishes', photo.pending);
      const imagePath = uploadedPath ?? (photo.removed ? null : photo.current);
      const saved = await saveWish(state.exchange.id, wishId, {
        ...values, reference_url: normalizedUrl.value, approx_price: priceText, image_path: imagePath,
      });
      clearTimeout(draftTimer);
      clearDraft(state, wishId);
      if (photo.current && photo.current !== imagePath) removeImage(photo.current);
      if (photo.pending) URL.revokeObjectURL(photo.pending.previewUrl);
      guard.dirty = false;
      toast(isComplete(saved)
        ? `Deseo ${numeral} guardado en tu carta.`
        : `Borrador guardado. Falta contar por qué te gustaría recibirlo.`);
      onDone(saved);
    } catch (error) {
      if (uploadedPath) removeImage(uploadedPath);
      writeDraft(state, wishId, values);
      alert.show(error.network
        ? `${error.message} Lo que escribiste sigue aquí y también en este dispositivo.`
        : error.message);
      alert.el.setAttribute('tabindex', '-1');
      alert.el.focus();
      setBusy(save, false);
      cancel.disabled = false;
    }
  });

  return form;
}

// ---------------------------------------------------------------------
// Tarjeta de un deseo en la carta
// ---------------------------------------------------------------------
function wishSlot(ctx, { wish, index, total, budget, onEdit, onMove, onDelete }) {
  const numeral = ROMAN[index];
  const complete = isComplete(wish);
  const over = isOverBudget(wish.approx_price, budget);
  const hasLocalDraft = differsFromSaved(readDraft(ctx.state, wish.id), wish);
  const label = wish.title || 'deseo sin nombre';

  const status = complete
    ? h('span', { class: 'badge badge--ok' }, icon('check', { size: 14 }), 'Completo')
    : h('span', { class: 'badge badge--draft' }, `Borrador · falta ${!wish.title ? 'el nombre' : 'la explicación'}`);

  const action = (iconName, text, handler, { disabled = false, aria } = {}) => {
    const b = h('button', { class: 'icon-btn', type: 'button', 'aria-label': aria ?? `${text}: «${label}»`, disabled }, icon(iconName, { size: 20 }), h('span', { class: 'icon-btn__text' }, text));
    b.addEventListener('click', handler);
    return b;
  };

  return h('li', { class: `wish-slot${complete ? ' is-complete' : ' is-draft'}`, 'data-wish-id': wish.id },
    h('div', { class: 'wish-slot__head' },
      h('span', { class: 'wish-slot__numeral', 'aria-hidden': 'true' }, numeral),
      status),
    h('h3', { class: 'wish-slot__title' }, wish.title || 'Deseo sin nombre'),
    wish.reason ? h('p', { class: 'wish-slot__reason' }, wish.reason.length > 160 ? `${wish.reason.slice(0, 157)}…` : wish.reason) : null,
    wish.image_path ? privateImage(wish.image_path, `Fotografía de «${label}»`, 'wish-slot__photo') : null,
    wish.approx_price != null ? h('p', { class: `wish-slot__price${over ? ' is-over' : ''}` },
      `Precio aproximado: ${formatPEN(wish.approx_price)}`,
      over ? h('strong', {}, ` · supera el presupuesto (${formatPEN(budget)})`) : null) : null,
    hasLocalDraft ? h('p', { class: 'wish-slot__local' }, 'Hay cambios sin guardar en este dispositivo.') : null,
    h('div', { class: 'wish-slot__actions' },
      action('edit', 'Editar', onEdit),
      action('up', 'Subir', () => onMove(-1), { disabled: index === 0, aria: `Subir «${label}» una posición` }),
      action('down', 'Bajar', () => onMove(1), { disabled: index === total - 1, aria: `Bajar «${label}» una posición` }),
      action('trash', 'Eliminar', onDelete)),
  );
}

// ---------------------------------------------------------------------
// Vista
// ---------------------------------------------------------------------
export async function myLetterView(ctx) {
  const { state } = ctx;
  const exchangeId = state.exchange.id;
  const me = state.progress[state.me.role];
  const partnerName = state.partner?.display_name ?? 'tu pareja';
  const partnerSealed = Boolean(state.partner && state.progress[state.partner.role]?.letter_sealed_at);
  const revealed = Boolean(state.exchange.letters_revealed_at);
  const sealed = Boolean(me?.letter_sealed_at);
  const budget = state.config.budget_max;
  const configConfirmed = Boolean(state.config.confirmed_at);

  let wishes = await listWishes(state.me.participant_id);
  const container = h('div', { class: 'stage' });
  const header = pageHeader({
    kicker: 'Etapa II · La carta de los tres deseos',
    title: 'Mi carta de deseos',
    lead: 'Tres deseos, igualmente válidos. No hay un favorito: el orden es solo visual.',
  });

  const reload = async () => {
    wishes = await listWishes(state.me.participant_id);
    renderList();
  };

  /** Tras guardar o cancelar, vuelve la vista y el foco al deseo editado. */
  function focusWish(wishId) {
    const card = wishId ? container.querySelector(`[data-wish-id="${wishId}"]`) : null;
    const target = card?.querySelector('.icon-btn') ?? container.querySelector('.wish-slot.is-empty .btn') ?? container.querySelector('h1');
    if (!target) return;
    target.focus({ preventScroll: true });
    revealIfHidden(card ?? target);
  }

  function openEditor(wish, index) {
    const editor = wishEditor(ctx, {
      wish, numeral: ROMAN[index],
      onDone: async (saved) => { await reload(); focusWish(saved?.id); },
      onCancel: () => { renderList(); focusWish(wish?.id); },
    });
    fill(container, header, editor);
    requestAnimationFrame(() => editor.querySelector('#wish-editor-title')?.scrollIntoView({ block: 'start' }));
    requestAnimationFrame(() => editor.querySelector('input[name="title"]')?.focus({ preventScroll: true }));
  }

  async function move(index, direction) {
    const ids = wishes.map((w) => w.id);
    const target = index + direction;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      await reorderWishes(exchangeId, ids);
      await reload();
      // El foco sigue al deseo movido: mismo botón si sigue activo, si no el opuesto.
      const item = container.querySelector(`[data-wish-id="${ids[target]}"]`);
      const same = item?.querySelector(`.icon-btn[aria-label^="${direction < 0 ? 'Subir' : 'Bajar'}"]:not([disabled])`);
      const other = item?.querySelector(`.icon-btn[aria-label^="${direction < 0 ? 'Bajar' : 'Subir'}"]:not([disabled])`);
      (same || other || item?.querySelector('.icon-btn'))?.focus();
      toast('Orden actualizado.');
    } catch (error) {
      toast(error.message, { tone: 'error' });
    }
  }

  async function remove(wish) {
    const result = await confirmDialog({
      title: 'Eliminar este deseo',
      body: h('p', {}, `«${wish.title || 'Deseo sin nombre'}» desaparecerá de tu carta. Podrás escribir otro en su lugar.`),
      confirmLabel: 'Eliminar',
      tone: 'danger',
      onConfirm: () => deleteWish(exchangeId, wish.id),
    });
    if (!result) return;
    removeImage(result.image_path);
    clearDraft(state, wish.id);
    toast('Deseo eliminado.');
    reload();
  }

  async function seal() {
    const result = await confirmDialog({
      title: 'Revisa tu carta antes de sellarla',
      body: h('div', {},
        h('ol', { class: 'review-list' }, wishes.map((w, i) => h('li', {},
          h('strong', {}, `${ROMAN[i]} · ${w.title}`),
          h('span', {}, w.reason.length > 120 ? `${w.reason.slice(0, 117)}…` : w.reason)))),
        h('p', {}, 'Sellar la carta confirma tu lista. ', `Podrás deshacerlo solo mientras la carta de ${partnerName} siga abierta.`)),
      confirmLabel: 'Sellar mi carta',
      onConfirm: () => sealLetter(exchangeId),
    });
    if (!result) return;
    await playCeremony({
      variant: 'seal',
      title: 'Tu carta está sellada',
      message: result.revealed
        ? `Tres deseos han quedado a salvo bajo este sello. La carta de ${partnerName} también lo está: seis deseos han sido escritos y es momento de descubrirlos.`
        : 'Tres pequeños deseos esperan ser descubiertos. Copito está esperando que llegue la segunda carta.',
      actionLabel: result.revealed ? 'Descubrir sus deseos' : 'Continuar',
    });
    if (result.revealed) ctx.navigate('/su-carta');
    else ctx.refresh({ focus: true });
  }

  function renderSealed() {
    const unseal = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Deshacer el sellado');
    unseal.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Deshacer el sellado',
        body: h('p', {}, `Tu carta volverá a abrirse para que puedas cambiarla. ${partnerName} verá que todavía no está sellada.`),
        confirmLabel: 'Deshacer el sellado',
        onConfirm: () => unsealLetter(exchangeId),
      });
      if (!ok) return;
      toast('Tu carta vuelve a estar abierta.');
      ctx.refresh({ focus: true });
    });

    fill(container,
      header,
      h('section', { class: 'sealed-letter', 'aria-labelledby': 'sealed-title' },
        h('div', { class: 'envelope-art', 'aria-hidden': 'true' },
          h('div', { class: 'envelope-art__body' }), h('div', { class: 'envelope-art__flap' }),
          h('div', { class: 'seal envelope-art__seal' }, '✦')),
        h('h2', { class: 'sealed-letter__title', id: 'sealed-title' }, 'Tu carta está sellada'),
        h('p', { class: 'sealed-letter__text' }, 'Tres pequeños deseos esperan ser descubiertos.'),
        h('p', { class: 'sealed-letter__meta' }, `Sellada el ${formatShortDateTime(me.letter_sealed_at)}.`)),
      revealed
        ? notice('Ambas cartas están abiertas: tu carta quedó guardada tal como la sellaste.', 'info')
        : partnerSealed
          ? null
          : characterNote('Copito', 'Tu carta está lista. Copito está esperando que llegue la segunda.'),
      h('section', { class: 'letter-review', 'aria-labelledby': 'letter-review-title' },
        h('h2', { class: 'section-title', id: 'letter-review-title' }, 'Lo que escribiste'),
        h('ol', { class: 'letter-review__list' }, wishes.map((w, i) => h('li', {}, wishDetails(w, { numeral: ROMAN[i], compact: false }))))),
      revealed ? null : h('div', { class: 'stage-actions' },
        h('p', { class: 'stage-actions__hint' }, `Mientras la carta de ${partnerName} siga abierta, puedes deshacer el sellado para cambiar algo.`),
        unseal),
    );
  }

  function renderList() {
    ctx.guard.dirty = false;
    if (sealed) return renderSealed();
    const completeCount = wishes.filter(isComplete).length;
    const anyOver = wishes.some((w) => isOverBudget(w.approx_price, budget));
    const ready = wishes.length === 3 && completeCount === 3 && configConfirmed && !anyOver;

    const progressText = completeCount === 3 && wishes.length === 3
      ? 'Tu carta está lista para ser sellada.'
      : `${completeCount} de 3 deseos escritos.`;

    const slots = wishes.map((wish, index) => wishSlot(ctx, {
      wish, index, total: wishes.length, budget,
      onEdit: () => openEditor(wish, index),
      onMove: (direction) => move(index, direction),
      onDelete: () => remove(wish),
    }));
    for (let i = wishes.length; i < 3; i += 1) {
      const write = h('button', { class: 'btn btn--gold', type: 'button' }, `Escribir el deseo ${ROMAN[i]}`);
      write.addEventListener('click', () => openEditor(null, i));
      slots.push(h('li', { class: 'wish-slot is-empty' },
        h('span', { class: 'wish-slot__numeral', 'aria-hidden': 'true' }, ROMAN[i]),
        h('p', { class: 'wish-slot__empty' }, 'Un espacio esperando un deseo.'),
        i === wishes.length ? write : null));
    }

    const sealButton = h('button', {
      class: 'btn btn--primary btn--seal', type: 'button', 'aria-disabled': String(!ready), 'aria-describedby': 'seal-requirements',
    }, h('span', { class: 'seal seal--mini', 'aria-hidden': 'true' }, '✦'), 'Sellar mi carta');
    sealButton.addEventListener('click', () => {
      if (!ready) {
        toast('Todavía falta algo para sellar: revisa la lista de requisitos.', { tone: 'error' });
        return;
      }
      seal();
    });

    fill(container,
      header,
      h('p', { class: 'letter-progress', role: 'status' },
        h('span', { class: 'letter-progress__count' }, progressText),
        budget != null ? h('span', {}, ` Presupuesto acordado: ${formatPEN(budget)}.`) : null,
        state.config.wishes_deadline ? h('span', {}, ` Fecha límite: ${formatDate(state.config.wishes_deadline)}.`) : null),
      configConfirmed ? null : notice('Puedes escribir y guardar borradores. Podrás sellar la carta cuando ambos confirmen el acuerdo.', 'info',
        h('a', { href: '#/acuerdo' }, 'Ir al acuerdo')),
      partnerSealed ? characterNote('Copito', `Copito informa que ${partnerName} ya selló su carta.`) : null,
      h('ol', { class: 'wish-slots', 'aria-label': 'Tus deseos' }, slots),
      h('section', { class: 'seal-panel paper', 'aria-labelledby': 'seal-title' },
        h('h2', { class: 'seal-panel__title', id: 'seal-title' }, 'Sellar la carta'),
        h('p', {}, 'El sellado confirma tu lista y la guarda en secreto hasta que ambas cartas estén cerradas.'),
        h('div', { id: 'seal-requirements' }, checklist([
          [wishes.length === 3 && completeCount === 3, 'Tres deseos, cada uno con nombre y explicación'],
          [configConfirmed, 'Acuerdo de fecha y presupuesto confirmado por ambos'],
          [!anyOver, 'Ningún precio supera el presupuesto acordado'],
        ], 'Requisitos para sellar')),
        sealButton),
    );
  }

  renderList();
  return container;
}

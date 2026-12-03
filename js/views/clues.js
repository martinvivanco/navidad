/**
 * #/pistas — Etapa VI. Cada participante puede dejar hasta tres pistas
 * (canción, fragmento visual y acertijo) sobre el regalo que prepara.
 *
 * - Borrador (release_at NULL), programada (futuro) o revelada (pasado).
 * - La hora válida es la del servidor: la RLS solo entrega a la pareja
 *   las pistas cuya hora ya pasó, y programar no genera ninguna señal.
 * - Una pista revelada no puede editarse ni borrarse.
 */
import { h, fill, field, textareaField, formAlert, setBusy, toast, normalizeUrl, revealIfHidden } from '../ui.js';
import { listClues, saveClue, publishClue, unpublishClue, deleteClue } from '../api.js';
import { removeImage } from '../images.js';
import { confirmDialog } from '../dialog.js';
import { icon } from '../icons.js';
import { AppError } from '../errors.js';
import { serverNow, formatDateTime, limaParts, limaIso, atEnd } from '../time.js';
import {
  pageHeader, notice, characterNote, lockedPanel, clueContent, releasedLabel, CLUE_KINDS,
} from './components.js';
import { photoPicker } from './photo-picker.js';

const KIND_ORDER = ['song', 'image', 'riddle'];
const KIND_HINTS = {
  song: 'Una canción cuyo título o letra insinúe algo, sin decirlo.',
  image: 'Un detalle, una textura, un color: una imagen parcial que despierte curiosidad.',
  riddle: 'Una adivinanza breve. Ingeniosa, pero no imposible.',
};
const MAX_SCHEDULE_DAYS = 90;

// ---------------------------------------------------------------------
// Novedades por dispositivo: cuántas pistas de la pareja ya se vieron.
// ---------------------------------------------------------------------
const seenKey = (state) => `el-arte-de-desear.clues-seen.${state.exchange.id}.${state.me.participant_id}`;
const openedKey = (state) => `el-arte-de-desear.clues-opened.${state.exchange.id}.${state.me.participant_id}`;

function partnerReleased(state) {
  return state.partner ? Number(state.progress[state.partner.role]?.clues_released) || 0 : 0;
}

/** Pistas reveladas de la pareja que todavía no se vieron en este dispositivo. */
export function unseenPartnerClues(state) {
  let seen = 0;
  try { seen = Number(localStorage.getItem(seenKey(state))) || 0; } catch { /* sin almacenamiento */ }
  return Math.max(0, partnerReleased(state) - seen);
}

function markCluesSeen(state) {
  try { localStorage.setItem(seenKey(state), String(partnerReleased(state))); } catch { /* sin efecto */ }
}

function readOpened(state) {
  try { return new Set(JSON.parse(localStorage.getItem(openedKey(state))) || []); } catch { return new Set(); }
}

function rememberOpened(state, id) {
  const opened = readOpened(state);
  opened.add(id);
  try { localStorage.setItem(openedKey(state), JSON.stringify([...opened])); } catch { /* sin efecto */ }
}

export function clueStatus(clue) {
  if (!clue) return 'empty';
  if (!clue.release_at) return 'draft';
  return Date.parse(clue.release_at) <= serverNow() ? 'released' : 'scheduled';
}

function missingForRelease(clue) {
  if (!clue) return 'la pista';
  if (clue.kind === 'song') {
    const missing = [!clue.song_title && 'el título', !clue.song_artist && 'el artista'].filter(Boolean);
    return missing.length ? missing.join(' y ') : null;
  }
  if (clue.kind === 'image') return clue.image_path ? null : 'la fotografía';
  return clue.riddle_text ? null : 'el texto del acertijo';
}

// ---------------------------------------------------------------------
// Pistas recibidas
// ---------------------------------------------------------------------
function receivedCard(state, clue) {
  const kind = CLUE_KINDS[clue.kind];
  const opened = readOpened(state).has(clue.id);
  const contentId = `clue-content-${clue.id}`;
  const content = h('div', { class: 'clue-card__content', id: contentId, tabindex: '-1', hidden: !opened },
    clueContent(clue, { authorName: state.partner.display_name }));
  const reveal = h('button', {
    class: 'btn btn--gold clue-card__reveal', type: 'button', 'aria-expanded': 'false', 'aria-controls': contentId, hidden: opened,
  }, icon('clue', { size: 18 }), 'Descubrir la pista');
  const card = h('article', { class: `clue-card paper${opened ? ' is-open' : ''}`, 'data-kind': clue.kind },
    h('header', { class: 'clue-card__head' },
      h('span', { class: 'clue-card__icon' }, icon(kind.icon, { size: 22 })),
      h('h3', { class: 'clue-card__title' }, kind.title),
      h('p', { class: 'clue-card__meta' }, releasedLabel(clue))),
    reveal, content);
  reveal.addEventListener('click', () => {
    rememberOpened(state, clue.id);
    reveal.hidden = true;
    reveal.setAttribute('aria-expanded', 'true');
    content.hidden = false;
    card.classList.add('is-open', 'is-revealing');
    content.focus({ preventScroll: true });
    revealIfHidden(content, 'nearest');
  });
  return h('li', {}, card);
}

function receivedSection(state, clues, unseen) {
  const partnerName = state.partner.display_name;
  const released = clues
    .filter((c) => c.release_at && Date.parse(c.release_at) <= serverNow())
    .sort((a, b) => Date.parse(b.release_at) - Date.parse(a.release_at));
  return h('section', { class: 'clues-section', 'aria-labelledby': 'clues-received-title' },
    h('h2', { class: 'section-title', id: 'clues-received-title' }, `Pistas de ${partnerName} para ti`),
    unseen > 0
      ? characterNote('Copito', unseen === 1
        ? 'Copito trae una pista nueva para ti. Llegó volando, todavía con nieve en las alas.'
        : `Copito trae ${unseen} pistas nuevas para ti. Tuvo que hacer varios viajes.`)
      : null,
    released.length
      ? h('ul', { class: 'clue-cards' }, released.map((clue) => receivedCard(state, clue)))
      : h('p', { class: 'clues-empty' }, `Todavía no hay pistas. Copito vigila el buzón por si ${partnerName} deja alguna.`));
}

// ---------------------------------------------------------------------
// Mis pistas
// ---------------------------------------------------------------------
function clueEditor(ctx, { kind, clue, onDone, onCancel }) {
  const { state, guard } = ctx;
  const meta = CLUE_KINDS[kind];
  const status = clueStatus(clue);
  const titleId = `clue-editor-${kind}`;
  const markDirty = () => { guard.dirty = true; };

  const fields = [];
  let songTitle; let songArtist; let link; let riddle; let picker;
  if (kind === 'song') {
    songTitle = field({ label: 'Título de la canción', name: 'song_title', required: false, value: clue?.song_title ?? '' });
    songArtist = field({ label: 'Artista o intérprete', name: 'song_artist', required: false, value: clue?.song_artist ?? '' });
    link = field({
      label: 'Enlace para escucharla', name: 'link_url', type: 'url', inputmode: 'url', required: false,
      hint: 'Opcional. Un enlace https:// de YouTube, Spotify u otro sitio.', value: clue?.link_url ?? '',
    });
    songTitle.input.maxLength = 120;
    songArtist.input.maxLength = 120;
    link.input.maxLength = 2048;
    fields.push(songTitle.wrapper, songArtist.wrapper, link.wrapper);
  } else if (kind === 'image') {
    picker = photoPicker({
      label: 'Fragmento visual',
      hint: `Se guarda de forma privada. ${state.partner.display_name} solo podrá verla cuando la pista se revele.`,
      current: clue?.image_path ?? null,
      alt: 'Fragmento visual actual',
      onChange: markDirty,
    });
    fields.push(picker.el);
  } else {
    riddle = textareaField({ label: 'Tu acertijo', name: 'riddle_text', maxlength: 500, rows: 4, value: clue?.riddle_text ?? '' });
    fields.push(riddle.wrapper);
  }
  const comment = textareaField({
    label: 'Comentario (opcional)', name: 'comment', maxlength: 280, rows: 2, value: clue?.comment ?? '',
    hint: 'Una frase que acompañe la pista.',
  });

  const alert = formAlert();
  const cancel = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Cancelar');
  const save = h('button', { class: 'btn btn--primary', type: 'submit' }, status === 'scheduled' ? 'Guardar cambios' : 'Guardar borrador');
  const form = h('form', { class: 'clue-editor paper', novalidate: true, 'aria-labelledby': titleId, 'data-kind': kind },
    h('h3', { class: 'clue-editor__title', id: titleId, tabindex: '-1' }, icon(meta.icon, { size: 22 }), meta.title),
    h('p', { class: 'field__hint' }, KIND_HINTS[kind]),
    status === 'scheduled'
      ? notice(`Sigue programada para el ${atEnd(formatDateTime(clue.release_at))} Los cambios no alteran la hora.`, 'info')
      : null,
    fields, comment.wrapper, alert.el,
    h('div', { class: 'form__actions' }, cancel, save));

  form.addEventListener('input', markDirty);
  cancel.addEventListener('click', () => { guard.dirty = false; onCancel(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alert.clear();
    const data = { comment: comment.input.value.trim() || null };
    if (kind === 'song') {
      const normalized = normalizeUrl(link.input.value);
      if (normalized.error) { link.setError(normalized.error); link.input.focus(); return; }
      if (normalized.value) link.input.value = normalized.value;
      data.song_title = songTitle.input.value.trim() || null;
      data.song_artist = songArtist.input.value.trim() || null;
      data.link_url = normalized.value || null;
    } else if (kind === 'riddle') {
      data.riddle_text = riddle.input.value.trim() || null;
    }
    const hasContent = Object.values(data).some(Boolean) || picker?.hasPhoto();
    if (!hasContent) {
      alert.show('Escribe algo antes de guardar la pista.');
      return;
    }

    setBusy(save, true, 'Guardando…');
    cancel.disabled = true;
    let photo = null;
    try {
      if (picker) {
        photo = await picker.commit(state, 'clues');
        data.image_path = photo.path;
      }
      await saveClue(state.exchange.id, kind, data);
      picker?.cleanup(photo);
      guard.dirty = false;
      toast(status === 'scheduled' ? 'Pista actualizada. Sigue programada.' : 'Pista guardada como borrador. Solo tú puedes verla.');
      onDone();
    } catch (error) {
      picker?.rollback(photo);
      setBusy(save, false);
      cancel.disabled = false;
      alert.show(error.message);
      if (error.code === 'clue_already_released') onDone();
    }
  });
  return form;
}

function scheduleBody(state) {
  const now = serverNow();
  const today = limaParts(now).date;
  const max = limaParts(now + MAX_SCHEDULE_DAYS * 86_400_000).date;
  const tomorrow = limaParts(now + 86_400_000).date;
  const date = field({ label: 'Día', type: 'date', name: 'release_date', value: tomorrow });
  const time = field({ label: 'Hora (Lima)', type: 'time', name: 'release_time', value: '20:00' });
  date.input.min = today;
  date.input.max = max;
  time.input.step = '60';
  const body = h('div', { class: 'form' },
    h('p', {}, `Copito la entregará solo a esa hora. Hasta entonces, ${state.partner.display_name} no sabrá que existe.`),
    h('div', { class: 'form__row' }, date.wrapper, time.wrapper));
  return { body, date, time };
}

function mySlot(ctx, kind, clue, handlers) {
  const { state } = ctx;
  const meta = CLUE_KINDS[kind];
  const status = clueStatus(clue);
  const completed = Boolean(state.exchange.completed_at);
  const badge = {
    empty: h('span', { class: 'badge badge--muted' }, 'Sin escribir'),
    draft: h('span', { class: 'badge badge--draft' }, 'Borrador · solo tú la ves'),
    scheduled: h('span', { class: 'badge badge--scheduled' }, icon('clock', { size: 14 }), 'Programada'),
    released: h('span', { class: 'badge badge--ok' }, icon('check', { size: 14 }), 'Revelada'),
  }[status];

  const button = (label, iconName, onClick, extra = '') => {
    const b = h('button', { class: `icon-btn ${extra}`.trim(), type: 'button' },
      iconName ? icon(iconName, { size: 18 }) : null, h('span', {}, label));
    b.addEventListener('click', () => onClick(b));
    return b;
  };

  const actions = [];
  if (!completed) {
    if (status === 'empty') {
      actions.push(button('Escribir esta pista', 'edit', () => handlers.edit(kind, clue)));
    } else if (status === 'draft' || status === 'scheduled') {
      actions.push(button('Editar', 'edit', () => handlers.edit(kind, clue)));
      actions.push(button('Revelar ahora', 'envelope', () => handlers.publishNow(kind, clue)));
      actions.push(status === 'draft'
        ? button('Programar', 'clock', () => handlers.schedule(kind, clue))
        : button('Volver a borrador', null, (b) => handlers.unschedule(kind, b)));
      actions.push(button('Eliminar', 'trash', () => handlers.remove(kind, clue)));
    }
  }

  const slotAlert = formAlert();
  const meta2 = status === 'scheduled'
    ? h('p', { class: 'clue-slot__meta' }, `Se revelará el ${formatDateTime(clue.release_at)} (hora de Lima).`)
    : status === 'released'
      ? h('p', { class: 'clue-slot__meta' }, `${releasedLabel(clue)} · ${state.partner.display_name} ya puede verla y no puede cambiar.`)
      : null;

  return h('li', { class: `clue-slot is-${status}`, 'data-kind': kind },
    h('div', { class: 'clue-slot__head' },
      h('span', { class: 'clue-slot__icon' }, icon(meta.icon, { size: 22 })),
      h('h3', { class: 'clue-slot__title', tabindex: '-1' }, meta.title),
      badge),
    clue ? clueContent(clue) : h('p', { class: 'clue-slot__empty' }, KIND_HINTS[kind]),
    meta2, slotAlert.el,
    actions.length ? h('div', { class: 'clue-slot__actions' }, actions) : null);
}

function mySection(ctx, initialClues) {
  const { state } = ctx;
  const partnerName = state.partner.display_name;
  const exchangeId = state.exchange.id;
  const myStatus = state.progress[state.me.role]?.selection_status;
  const completed = Boolean(state.exchange.completed_at);
  const section = h('section', { class: 'clues-section', 'aria-labelledby': 'clues-mine-title' });
  const heading = h('h2', { class: 'section-title', id: 'clues-mine-title' }, `Mis pistas para ${partnerName}`);

  if (!myStatus || myStatus === 'pending') {
    return fill(section, heading,
      notice('Las pistas se habilitan después de confirmar tu elección secreta.', 'info',
        h('a', { href: '#/eleccion' }, 'Ir a mi elección')));
  }

  let clues = initialClues;
  const byKind = () => Object.fromEntries(clues.map((c) => [c.kind, c]));

  async function reload(focusKind) {
    try {
      clues = await listClues(state.me.participant_id);
    } catch (error) {
      toast(error.message, { tone: 'error' });
    }
    render();
    if (focusKind) focusSlot(focusKind);
  }

  function focusSlot(kind) {
    const slot = section.querySelector(`.clue-slot[data-kind="${kind}"]`);
    const target = slot?.querySelector('.icon-btn') ?? slot?.querySelector('.clue-slot__title');
    target?.focus({ preventScroll: true });
    if (slot) revealIfHidden(slot);
  }

  const fail = (kind, error) => {
    const alertEl = section.querySelector(`.clue-slot[data-kind="${kind}"] .form__alert`);
    if (alertEl) { alertEl.textContent = error.message; revealIfHidden(alertEl); } else toast(error.message, { tone: 'error' });
  };

  const handlers = {
    edit(kind, clue) {
      const editor = clueEditor(ctx, {
        kind, clue,
        onDone: () => reload(kind),
        onCancel: () => { render(); focusSlot(kind); },
      });
      const slot = section.querySelector(`.clue-slot[data-kind="${kind}"]`);
      slot.replaceWith(editor);
      requestAnimationFrame(() => {
        editor.scrollIntoView({ block: 'start' });
        (editor.querySelector('input:not([type=file]), textarea') ?? editor.querySelector('.photo-field button'))?.focus({ preventScroll: true });
      });
    },
    async publishNow(kind, clue) {
      const missing = missingForRelease(clue);
      if (missing) return fail(kind, new Error(`Para revelarla falta ${missing}. Edítala primero.`));
      const ok = await confirmDialog({
        title: 'Revelar la pista ahora',
        body: h('div', {},
          h('p', {}, `En cuanto la reveles, ${partnerName} podrá verla.`),
          h('p', {}, 'Una pista revelada ya no puede editarse ni borrarse.')),
        confirmLabel: 'Revelar ahora',
        onConfirm: () => publishClue(exchangeId, kind, null),
      });
      if (!ok) return;
      toast('Copito ya entregó tu pista.');
      reload(kind);
    },
    async schedule(kind, clue) {
      const missing = missingForRelease(clue);
      if (missing) return fail(kind, new Error(`Para programarla falta ${missing}. Edítala primero.`));
      const { body, date, time } = scheduleBody(state);
      const ok = await confirmDialog({
        title: 'Programar la revelación',
        body,
        confirmLabel: 'Programar',
        onConfirm: () => {
          if (!date.input.value || !time.input.value) throw new AppError('invalid', 'Elige el día y la hora.');
          const iso = limaIso(date.input.value, time.input.value.slice(0, 5));
          const at = Date.parse(iso);
          if (Number.isNaN(at) || at <= serverNow() + 60_000) throw new AppError('invalid', 'Elige un momento futuro (al menos dentro de un minuto).');
          if (at > serverNow() + MAX_SCHEDULE_DAYS * 86_400_000) throw new AppError('invalid', `Puedes programarla como máximo a ${MAX_SCHEDULE_DAYS} días.`);
          const celebration = state.config.celebration_at ? Date.parse(state.config.celebration_at) : null;
          if (celebration && at >= celebration) throw new AppError('invalid', `Programa la pista antes del encuentro (${formatDateTime(state.config.celebration_at)}).`);
          return publishClue(exchangeId, kind, iso);
        },
      });
      if (!ok) return;
      toast(`Pista programada para el ${atEnd(formatDateTime(ok.release_at))}`);
      reload(kind);
    },
    async unschedule(kind, buttonEl) {
      setBusy(buttonEl, true, 'Un momento…');
      try {
        await unpublishClue(exchangeId, kind);
        toast('La pista volvió a borrador.');
      } catch (error) {
        fail(kind, error);
      }
      reload(kind);
    },
    async remove(kind, clue) {
      const ok = await confirmDialog({
        title: 'Eliminar la pista',
        body: h('p', {}, `Se borrará «${CLUE_KINDS[kind].title.toLowerCase()}»${clue.release_at ? ' y su programación' : ''}. Podrás escribir otra después.`),
        confirmLabel: 'Eliminar',
        tone: 'danger',
        onConfirm: () => deleteClue(exchangeId, kind),
      });
      if (!ok) return;
      if (ok.image_path) removeImage(ok.image_path);
      toast('Pista eliminada.');
      reload(kind);
    },
  };

  function render() {
    const map = byKind();
    fill(section,
      heading,
      completed ? null : h('p', { class: 'clues-intro' },
        'Puedes dejar hasta tres pistas: una canción, un fragmento visual y un acertijo. Guárdalas como borrador, revélalas ahora o prográmalas para que Copito las entregue solo a la hora indicada.'),
      myStatus === 'reopened' && !completed
        ? notice('Reabriste tu elección: revisa que tus pistas sigan teniendo sentido.', 'warning')
        : null,
      h('ul', { class: 'clue-slots' }, KIND_ORDER.map((kind) => mySlot(ctx, kind, map[kind], handlers))));
  }
  render();
  return section;
}

export async function cluesView(ctx) {
  const { state } = ctx;
  const container = h('div', { class: 'stage' });
  const header = pageHeader({
    kicker: 'Etapa VI · Rincón de las pistas',
    title: 'El rincón de las pistas',
    lead: 'Pequeñas señales para que la espera tenga misterio, sin revelar el secreto.',
  });

  if (!state.exchange.letters_revealed_at || !state.partner) {
    return fill(container, header, lockedPanel({
      title: 'Las pistas todavía duermen',
      reason: 'Las pistas llegan después de abrir las cartas y elegir un deseo en secreto.',
      unlocksWhen: 'ambas cartas estén selladas y hayas confirmado tu elección.',
      action: h('a', { class: 'btn btn--primary', href: '#/mi-carta' }, 'Ir a las cartas'),
    }));
  }

  const [mine, theirs] = await Promise.all([
    listClues(state.me.participant_id),
    listClues(state.partner.participant_id),
  ]);
  const unseen = unseenPartnerClues(state);
  markCluesSeen(state);

  return fill(container,
    header,
    state.exchange.completed_at
      ? notice('Nuestra pequeña Navidad ya se celebró: las pistas quedaron guardadas tal como estaban.', 'info')
      : characterNote('Copito', 'Una buena pista despierta curiosidad sin revelar el regalo. Copito promete no leer las que lleva.'),
    receivedSection(state, theirs, unseen),
    mySection(ctx, mine));
}

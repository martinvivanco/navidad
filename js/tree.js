/**
 * Nuestro árbol: refleja únicamente estados persistidos y compartibles
 * (calculados por christmas_get_state). Nunca muestra qué deseo se eligió
 * ni el contenido de pistas o predicciones.
 *
 *   luces     → confirmaciones del acuerdo (la mitad por persona)
 *   adornos   → cartas selladas (uno por persona, con su inicial)
 *   regalos   → elecciones confirmadas (uno por persona)
 *   pistas    → pequeñas estrellas por cada pista revelada
 *   estrella  → se prepara el día del encuentro y brilla al completarlo
 *
 * El dibujo es SVG; los elementos interactivos son botones HTML de 44 px
 * superpuestos (objetivos táctiles reales, teclado y lectores de
 * pantalla). Debajo hay una alternativa textual completa: la información
 * nunca depende del color.
 */
import { h } from './ui.js';
import { characterNote } from './views/components.js';

const NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 240;
const VIEW_H = 270;
const ROLE_ORDER = ['martin', 'alison'];

const LIGHTS = [
  [96, 102], [120, 105], [144, 99], [82, 157], [106, 164], [136, 164],
  [160, 155], [66, 214], [96, 221], [128, 222], [160, 218], [182, 210],
];
const ORNAMENT_SLOTS = [[97, 132], [143, 132]];
const GIFT_SLOTS = [[81, 241], [159, 241]];
const CLUE_SLOTS = [
  [[74, 196], [92, 184], [108, 200]],
  [[132, 200], [148, 184], [166, 196]],
];
const STAR_PATH = 'M120.0 13.0 L122.7 20.3 L130.5 20.6 L124.4 25.4 L126.5 32.9 L120.0 28.6 L113.5 32.9 L115.6 25.4 L109.5 20.6 L117.3 20.3 Z';

function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null && value !== false) el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function orderedPeople(state) {
  const roles = Object.keys(state.progress ?? {});
  roles.sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a); const ib = ROLE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return roles.slice(0, 2).map((role) => ({ role, ...state.progress[role] }));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Modelo del árbol a partir del estado compartible. */
export function treeModel(state) {
  const people = orderedPeople(state);
  const completed = Boolean(state.exchange.completed_at);
  const lightsFor = (person) => Boolean(state.config?.confirmed_at) || Boolean(person.config_confirmed);
  const lit = LIGHTS.map((_, index) => {
    if (completed || state.config?.confirmed_at) return true;
    const person = people[index % 2];
    return person ? lightsFor(person) : false;
  });
  const litCount = lit.filter(Boolean).length;
  const star = completed ? 'lit' : state.exchange.celebration_open ? 'ready' : 'dim';

  const items = [];
  items.push({
    id: 'star', x: 120, y: 23, earned: star === 'lit',
    label: 'La estrella',
    status: { lit: 'brilla: el intercambio se celebró', ready: 'se está encendiendo: hoy es el día del encuentro', dim: 'apagada hasta el día del encuentro' }[star],
    character: 'Polar',
    message: {
      lit: 'La estrella brilla. Nuestra pequeña Navidad ya es un recuerdo que este árbol guardará.',
      ready: 'Hoy la estrella empieza a encenderse. Brillará del todo cuando ambos confirmen que celebramos el intercambio.',
      dim: 'La estrella se encenderá cuando ambos confirmemos, frente a frente, que celebramos nuestro intercambio.',
    }[star],
  });
  items.push({
    id: 'lights', x: 120, y: 105, earned: litCount > 0,
    label: 'Las luces',
    status: `${litCount} de ${LIGHTS.length} encendidas`,
    character: 'Polar',
    message: litCount === LIGHTS.length
      ? 'Las luces se encendieron cuando acordamos la fecha y el presupuesto. Polar las revisa cada noche.'
      : litCount
        ? 'Media guirnalda encendida: falta una confirmación del acuerdo para que brille entera.'
        : 'Las luces esperan nuestro acuerdo de fecha y presupuesto.',
  });

  people.forEach((person, index) => {
    const sealed = Boolean(person.letter_sealed_at);
    const chose = person.selection_status === 'confirmed';
    const clues = Number(person.clues_released) || 0;
    const name = person.display_name;
    items.push({
      id: `ornament-${person.role}`, slot: index, kind: 'ornament', initial: name[0],
      x: ORNAMENT_SLOTS[index][0], y: ORNAMENT_SLOTS[index][1], earned: sealed,
      label: `El adorno de la carta de ${name}`,
      status: sealed ? 'colgado: su carta está sellada' : 'pendiente: su carta aún no está sellada',
      character: 'Copito',
      message: sealed
        ? `Este adorno llegó con la carta sellada de ${name}. Tres deseos viajan dentro.`
        : `Aquí colgará el adorno de ${name} cuando selle su carta de deseos.`,
    });
    items.push({
      id: `gift-${person.role}`, slot: index, kind: 'gift', initial: name[0],
      x: GIFT_SLOTS[index][0], y: GIFT_SLOTS[index][1], earned: chose,
      label: `El regalo que preparará ${name}`,
      status: chose ? 'envuelto: ya eligió' : person.selection_status === 'reopened' ? 'en revisión' : 'todavía sin elegir',
      character: 'Sapi',
      message: chose
        ? `${name} ya eligió. Lo que hay dentro figura en un expediente clasificado.`
        : person.selection_status === 'reopened'
          ? `${name} está revisando su elección. Sapi no hará preguntas.`
          : `Este hueco bajo el árbol espera el regalo que ${name} elegirá en secreto.`,
    });
    if (clues > 0) {
      const [cx, cy] = CLUE_SLOTS[index][0];
      items.push({
        id: `clues-${person.role}`, slot: index, kind: 'clues', count: Math.min(clues, 3),
        x: cx, y: cy, earned: true,
        label: `Las pistas de ${name}`,
        status: plural(clues, 'pista revelada', 'pistas reveladas'),
        character: 'Copito',
        message: person.is_me
          ? `Tus ${plural(clues, 'pista ya cuelga', 'pistas ya cuelgan')} del árbol. Copito las entregó.`
          : `${name} colgó ${plural(clues, 'pista', 'pistas')} en el árbol. Puedes descubrirlas en el rincón de las pistas.`,
        link: person.is_me ? null : '/pistas',
      });
    }
  });

  return { items, lit, star, completed };
}

function ornamentShape(item) {
  if (!item.earned) {
    return s('circle', { class: 'tree__placeholder', cx: item.x, cy: item.y, r: 8.5 });
  }
  return s('g', { class: `tree__ornament tree__ornament--${item.slot}` },
    s('rect', { class: 'tree__ornament-cap', x: item.x - 2.2, y: item.y - 11.5, width: 4.4, height: 3.5, rx: 0.8 }),
    s('circle', { cx: item.x, cy: item.y, r: 8.5 }),
    s('text', { class: 'tree__initial', x: item.x, y: item.y + 3 }, item.initial));
}

function giftShape(item) {
  const w = 30; const hgt = 20;
  const x = item.x - w / 2; const y = item.y - hgt / 2;
  if (!item.earned) {
    return s('rect', { class: 'tree__placeholder', x, y, width: w, height: hgt, rx: 2 });
  }
  return s('g', { class: `tree__gift tree__gift--${item.slot}` },
    s('rect', { class: 'tree__gift-box', x, y, width: w, height: hgt, rx: 2 }),
    s('path', { class: 'tree__gift-ribbon', d: `M${item.x} ${y} V${y + hgt} M${x} ${item.y} H${x + w}` }),
    s('path', { class: 'tree__gift-bow', d: `M${item.x} ${y} q-7 -7 -8 -1 q2 3 8 1 q7 -7 8 -1 q-2 3 -8 1` }),
    s('text', { class: 'tree__initial tree__initial--gift', x: x + 7, y: y + hgt - 4 }, item.initial));
}

function clueShapes(item) {
  return CLUE_SLOTS[item.slot].slice(0, item.count).map(([x, y]) =>
    s('path', { class: 'tree__clue', d: `M${x} ${y - 5} L${x + 1.6} ${y - 1.4} L${x + 5} ${y} L${x + 1.6} ${y + 1.4} L${x} ${y + 5} L${x - 1.6} ${y + 1.4} L${x - 5} ${y} L${x - 1.6} ${y - 1.4} Z` }));
}

function summary(model) {
  return model.items.map((item) => `${item.label}: ${item.status}`).join('. ');
}

/** SVG del árbol (sin interacción). */
export function treeArt(model, { celebrate = false, label } = {}) {
  const ornaments = model.items.filter((i) => i.kind === 'ornament').map(ornamentShape);
  const gifts = model.items.filter((i) => i.kind === 'gift').map(giftShape);
  const clues = model.items.filter((i) => i.kind === 'clues').map(clueShapes);
  return s('svg', {
    class: `tree tree--live tree--star-${model.star}${celebrate ? ' tree--celebrate' : ''}`,
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    role: 'img',
    'aria-label': label ?? `Nuestro árbol. ${summary(model)}.`,
  },
  s('path', { class: 'tree__star', d: STAR_PATH }),
  s('path', { class: 'tree__outline', d: 'M120 40 L78 102 L96 100 L58 160 L80 157 L38 222 L202 222 L160 157 L182 160 L144 100 L162 102 Z' }),
  s('path', { class: 'tree__trunk', d: 'M111 222 V242 H129 V222' }),
  s('path', { class: 'tree__garland', d: 'M86 96 Q120 114 154 94' }),
  s('path', { class: 'tree__garland', d: 'M70 150 Q122 174 170 148' }),
  s('path', { class: 'tree__garland', d: 'M52 208 Q124 234 190 206' }),
  s('path', { class: 'tree__ground', d: 'M50 252 H190' }),
  s('g', { class: 'tree__lights' },
    LIGHTS.map(([cx, cy], index) => s('circle', { class: model.lit[index] ? 'is-lit' : 'is-off', cx, cy, r: 2.6 }))),
  ornaments, clues, gifts);
}

/** Árbol interactivo con mensajes de los personajes y alternativa textual. */
export function christmasTree(state, { celebrate = false } = {}) {
  const model = treeModel(state);
  const art = treeArt(model, { celebrate });
  art.setAttribute('aria-hidden', 'true');
  art.removeAttribute('role');
  art.removeAttribute('aria-label');

  const message = h('div', { class: 'tree-message', 'aria-live': 'polite' },
    h('p', { class: 'tree-message__hint' }, 'Toca la estrella, las luces, los adornos o los regalos para saber qué cuentan Polar, Sapi y Copito.'));

  let active = null;
  const buttons = model.items.map((item) => {
    const button = h('button', {
      class: `tree-spot${item.earned ? '' : ' is-pending'}`,
      type: 'button',
      'aria-label': `${item.label}: ${item.status}`,
      'aria-pressed': 'false',
    });
    button.style.left = `${(item.x / VIEW_W) * 100}%`;
    button.style.top = `${(item.y / VIEW_H) * 100}%`;
    button.addEventListener('click', () => {
      if (active) active.setAttribute('aria-pressed', 'false');
      active = button;
      button.setAttribute('aria-pressed', 'true');
      const link = item.link ? h('a', { class: 'link-btn', href: `#${item.link}` }, 'Ir al rincón de las pistas') : null;
      message.replaceChildren(characterNote(item.character, item.message, ...(link ? [link] : [])));
    });
    return button;
  });

  const legend = h('details', { class: 'tree-legend' },
    h('summary', {}, 'Qué hay en nuestro árbol'),
    h('ul', { class: 'tree-legend__list' },
      model.items.map((item) => h('li', { 'data-done': String(item.earned) },
        h('strong', {}, `${item.label}: `), item.status))));

  return h('div', { class: 'tree-block' },
    h('div', { class: 'tree-stage' }, art, buttons),
    message,
    legend);
}

import { h } from '../ui.js';

/**
 * #/ — panel principal. Muestra exclusivamente estados compartibles,
 * calculados por christmas_get_state() en el servidor.
 */

const STEPS = [
  'Preparación del intercambio',
  'Registro de los tres deseos',
  'Sellado de ambas cartas',
  'Revelación de los deseos',
  'Elección secreta',
  'Preparación del regalo y pistas',
  'Celebración del intercambio',
  'Recuerdo final',
];

/** Índice (0-7) de la etapa en curso según el estado del servidor. */
export function currentStepIndex(state) {
  const me = state.progress[state.me.role];
  switch (state.stage) {
    case 'configuration': return 0;
    case 'wishes': return me?.letter_sealed_at ? 2 : 1;
    case 'selection': return 4;
    case 'preparation': return 5;
    case 'celebration': return 6;
    case 'memories': return 7;
    default: return 0;
  }
}

function characterMessage(state) {
  const me = state.progress[state.me.role];
  const partner = state.partner ? state.progress[state.partner.role] : null;
  switch (state.stage) {
    case 'configuration':
      return ['Polar', 'P', 'Polar considera que nuestro árbol espera una fecha y un presupuesto para empezar a brillar.'];
    case 'wishes':
      if (me?.letter_sealed_at && !partner?.letter_sealed_at) {
        return ['Copito', 'C', 'Tu carta está lista. Copito está esperando que llegue la segunda.'];
      }
      if (!me?.letter_sealed_at && partner?.letter_sealed_at) {
        return ['Copito', 'C', 'Copito informa que alguien acaba de sellar su carta.'];
      }
      return ['Copito', 'C', 'Copito prepara su bolsa de mensajero: tres deseos esperan ser escritos.'];
    case 'selection':
      return ['Sapi', 'S', 'Informe de Sapi: el expediente permanece bajo estricta confidencialidad.'];
    case 'preparation':
      return ['Polar', 'P', 'Polar considera que nuestro árbol está cada día más cerca de recibir sus regalos.'];
    case 'celebration':
      return ['Polar', 'P', 'Hay secretos que merecen descubrirse frente a frente.'];
    case 'memories':
      return ['Polar', 'P', 'Algunos regalos terminan cuando se abre el envoltorio. Otros apenas comienzan a convertirse en recuerdos.'];
    default:
      return ['Polar', 'P', 'Polar vigila el árbol.'];
  }
}

function personCard(progress, isMe) {
  const items = [
    [progress.config_confirmed, progress.config_confirmed ? 'Fecha y presupuesto confirmados' : 'Fecha y presupuesto por confirmar'],
    [Boolean(progress.letter_sealed_at), progress.letter_sealed_at ? 'Carta sellada' : 'Carta sin sellar'],
    [progress.selection_status === 'confirmed', {
      confirmed: 'Regalo elegido',
      reopened: 'Elección en revisión',
      pending: 'Regalo por elegir',
    }[progress.selection_status] || 'Regalo por elegir'],
    [progress.clues_released > 0, progress.clues_released === 0
      ? 'Sin pistas publicadas'
      : `${progress.clues_released} ${progress.clues_released === 1 ? 'pista publicada' : 'pistas publicadas'}`],
  ];
  if (progress.celebration_confirmed_at) items.push([true, 'Celebración confirmada']);

  return h('article', { class: 'person' },
    h('h3', { class: 'person__name' }, isMe ? `${progress.display_name} (tú)` : progress.display_name),
    h('ul', { class: 'person__list' },
      items.map(([done, label]) => h('li', { 'data-done': String(Boolean(done)) }, label))),
  );
}

function introSection({ onDismiss }) {
  const start = h('button', { class: 'btn btn--primary', type: 'button' }, 'Comenzar');
  const skip = h('button', { class: 'link-btn', type: 'button' }, 'Omitir introducción');
  const section = h('section', { class: 'intro paper', 'aria-labelledby': 'intro-title' },
    h('div', { class: 'seal', 'aria-hidden': 'true' }, '✦'),
    h('h2', { class: 'intro__title', id: 'intro-title' }, 'Nuestra pequeña Navidad'),
    h('p', { class: 'intro__text' },
      'Esta Navidad, aunque cada uno comparta la Nochebuena con su familia, tendremos un pequeño lugar que nos pertenecerá solamente a nosotros.'),
    h('p', { class: 'intro__text' },
      'Escribiremos tres deseos cada uno, los sellaremos y, cuando ambas cartas estén cerradas, las abriremos. Cada uno elegirá en secreto un deseo del otro, dejará pistas si quiere, y nos encontraremos bajo el mismo árbol para descubrirlo frente a frente.'),
    h('div', { class: 'intro__actions' }, start, skip),
  );
  const dismiss = async (event) => {
    start.disabled = true;
    skip.disabled = true;
    await onDismiss(event.currentTarget === start ? 'start' : 'skip');
  };
  start.addEventListener('click', dismiss);
  skip.addEventListener('click', dismiss);
  return section;
}

export function homeView(state, { onSignOut, onDismissIntro }) {
  const stepIndex = currentStepIndex(state);
  const [characterName, initial, message] = characterMessage(state);
  const roles = Object.keys(state.progress).sort((a, b) =>
    (state.progress[b].is_me ? 1 : 0) - (state.progress[a].is_me ? 1 : 0));

  const signOutButton = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Cerrar sesión');
  signOutButton.addEventListener('click', onSignOut);

  return h('div', { class: 'home view-enter' },
    h('header', { class: 'home__top' },
      h('p', { class: 'home__brand' }, 'El arte de desear', h('small', { lang: 'de' }, state.exchange.edition_label)),
      h('nav', { class: 'home__account', 'aria-label': 'Cuenta' },
        h('a', { class: 'btn btn--ghost', href: '#/clave' }, 'Cambiar contraseña'),
        signOutButton),
    ),

    state.me.intro_seen ? null : introSection({ onDismiss: onDismissIntro }),

    h('section', { class: 'home__welcome', 'aria-labelledby': 'home-greeting' },
      h('h1', { class: 'home__greeting', id: 'home-greeting', lang: 'de' }, state.me.greeting),
      h('p', { class: 'home__lead' }, 'Hay deseos que se escriben en cartas y otros que encuentran la manera de hacerse realidad.'),
    ),

    h('div', { class: 'home__grid' },
      h('section', { class: 'panel', 'aria-labelledby': 'path-title' },
        h('p', { class: 'panel__kicker' }, 'Nuestro camino'),
        h('h2', { class: 'panel__title', id: 'path-title' }, STEPS[stepIndex]),
        h('ol', { class: 'stage-steps' },
          STEPS.map((label, index) => {
            const status = index < stepIndex ? 'done' : index === stepIndex ? 'current' : 'pending';
            return h('li', { 'data-state': status, 'aria-current': status === 'current' ? 'step' : null },
              h('span', {}, label),
              h('span', { class: 'stage-steps__state' },
                status === 'done' ? 'Completada' : status === 'current' ? 'En curso' : 'Pendiente'));
          })),
      ),

      h('section', { class: 'panel', 'aria-labelledby': 'people-title' },
        h('p', { class: 'panel__kicker' }, 'Cómo vamos'),
        h('h2', { class: 'panel__title', id: 'people-title' }, 'Nuestro progreso'),
        state.partner ? null : h('p', { class: 'panel__text' },
          'Tu pareja todavía no ha sido registrada en esta experiencia.'),
        h('div', { class: 'people' }, roles.map((role) => personCard(state.progress[role], state.progress[role].is_me))),
        h('p', { class: 'panel__text' }, 'Aquí solo aparece lo que puede compartirse. Los secretos se quedan donde deben.'),
      ),

      h('aside', { class: 'panel panel--wide character-note', 'aria-label': `Mensaje de ${characterName}` },
        h('span', { class: 'character-note__badge', 'aria-hidden': 'true' }, initial),
        h('div', {},
          h('p', { class: 'character-note__name' }, characterName),
          h('p', { class: 'character-note__text' }, message)),
      ),
    ),
  );
}

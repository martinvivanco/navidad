/**
 * #/ — panel principal. Muestra solo estados compartibles (calculados por
 * christmas_get_state en el servidor) y el siguiente paso para quien mira.
 */
import { h, fill } from '../ui.js';
import { markIntroSeen } from '../api.js';
import { characterNote } from './components.js';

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

/** Siguiente paso para quien mira: [título, texto, enlace, etiqueta]. */
export function nextStep(state) {
  const me = state.progress[state.me.role] ?? {};
  const partnerRole = state.partner?.role;
  const partner = partnerRole ? state.progress[partnerRole] : null;
  const partnerName = state.partner?.display_name ?? 'tu pareja';
  const c = state.config;

  switch (state.stage) {
    case 'configuration':
      if (c.version === 0) return ['Acordemos fecha y presupuesto', 'Para empezar, propón cuándo será nuestra pequeña Navidad y el límite de cada regalo.', '/acuerdo', 'Proponer el acuerdo'];
      if (!me.config_confirmed) return [`${partnerName} propuso un acuerdo`, 'Revísalo: puedes confirmarlo o sugerir un cambio.', '/acuerdo', 'Revisar la propuesta'];
      return [`Esperando a ${partnerName}`, `Confirmaste el acuerdo; falta su confirmación. Mientras tanto, puedes empezar a escribir tu carta como borrador.`, '/mi-carta', 'Escribir mi carta'];
    case 'wishes':
      if (!c.confirmed_at) return ['El acuerdo cambió', 'Hay una nueva versión del acuerdo que necesita la confirmación de ambos.', '/acuerdo', 'Revisar el acuerdo'];
      if (!me.letter_sealed_at) {
        const done = me.wishes_complete ?? 0;
        return done === 3 && me.wishes_saved === 3
          ? ['Tu carta está lista para ser sellada', 'Revísala una última vez y séllala.', '/mi-carta', 'Sellar mi carta']
          : ['Escribe tus tres deseos', `${done} de 3 deseos escritos.`, '/mi-carta', done ? 'Seguir escribiendo' : 'Empezar mi carta'];
      }
      return ['Tu carta está sellada', `Tres pequeños deseos esperan ser descubiertos. Falta que ${partnerName} selle la suya.`, '/su-carta', 'Ver su sobre'];
    case 'selection':
      if (me.selection_status === 'confirmed') return ['Tu secreto está protegido', `Ya elegiste. Falta que ${partnerName} elija uno de tus deseos.`, '/eleccion', 'Ver mi elección'];
      return ['Seis deseos han sido escritos', 'Es momento de descubrirlos y elegir uno en secreto.', '/su-carta', 'Abrir los sobres'];
    case 'preparation':
      return ['Los dos secretos están guardados', 'Ambos eligieron. Es momento de preparar los regalos.', '/eleccion', 'Recordar mi elección'];
    case 'celebration':
      return ['Llegó el día', 'Hay secretos que merecen descubrirse frente a frente.', '/eleccion', 'Recordar mi elección'];
    default:
      return ['Nuestra pequeña Navidad', 'Algunos regalos terminan cuando se abre el envoltorio. Otros apenas comienzan a convertirse en recuerdos.', '/', 'Inicio'];
  }
}

function characterFor(state) {
  const me = state.progress[state.me.role];
  const partner = state.partner ? state.progress[state.partner.role] : null;
  switch (state.stage) {
    case 'configuration':
      return ['Polar', 'Polar considera que nuestro árbol espera una fecha y un presupuesto para empezar a brillar.'];
    case 'wishes':
      if (me?.letter_sealed_at && !partner?.letter_sealed_at) return ['Copito', 'Tu carta está lista. Copito está esperando que llegue la segunda.'];
      if (!me?.letter_sealed_at && partner?.letter_sealed_at) return ['Copito', 'Copito informa que alguien acaba de sellar su carta.'];
      return ['Copito', 'Copito prepara su bolsa de mensajero: tres deseos esperan ser escritos.'];
    case 'selection':
      if (partner?.selection_status === 'confirmed') return ['Sapi', 'Informe de Sapi: alguien ha elegido uno de tus deseos. El expediente permanece bajo estricta confidencialidad.'];
      return ['Sapi', 'Informe de Sapi: el expediente permanece bajo estricta confidencialidad.'];
    case 'preparation':
      return ['Polar', 'Polar considera que nuestro árbol está cada día más cerca de recibir sus regalos.'];
    case 'celebration':
      return ['Polar', 'Hay secretos que merecen descubrirse frente a frente.'];
    default:
      return ['Polar', 'Algunos regalos terminan cuando se abre el envoltorio. Otros apenas comienzan a convertirse en recuerdos.'];
  }
}

function personCard(progress) {
  const items = [
    [progress.config_confirmed, progress.config_confirmed ? 'Acuerdo confirmado' : 'Acuerdo por confirmar'],
    [Boolean(progress.letter_sealed_at), progress.letter_sealed_at ? 'Carta sellada' : 'Carta sin sellar'],
    [progress.selection_status === 'confirmed', {
      confirmed: 'Regalo elegido', reopened: 'Elección en revisión', pending: 'Regalo por elegir',
    }[progress.selection_status] || 'Regalo por elegir'],
    [progress.clues_released > 0, progress.clues_released === 0
      ? 'Sin pistas publicadas'
      : `${progress.clues_released} ${progress.clues_released === 1 ? 'pista publicada' : 'pistas publicadas'}`],
  ];
  if (progress.celebration_confirmed_at) items.push([true, 'Celebración confirmada']);
  return h('article', { class: 'person' },
    h('h3', { class: 'person__name' }, progress.is_me ? `${progress.display_name} (tú)` : progress.display_name),
    h('ul', { class: 'person__list' },
      items.map(([done, label]) => h('li', { 'data-done': String(Boolean(done)) },
        label, h('span', { class: 'visually-hidden' }, done ? ' (hecho)' : ' (pendiente)')))));
}

function introSection(ctx) {
  const start = h('button', { class: 'btn btn--primary', type: 'button' }, 'Comenzar');
  const skip = h('button', { class: 'link-btn', type: 'button' }, 'Omitir introducción');
  const dismiss = async () => {
    start.disabled = true;
    skip.disabled = true;
    try {
      await markIntroSeen(ctx.state.exchange.id);
    } catch (error) {
      ctx.toast(error.message, { tone: 'error' });
    }
    ctx.refresh({ focus: true });
  };
  start.addEventListener('click', dismiss);
  skip.addEventListener('click', dismiss);
  return h('section', { class: 'intro paper', 'aria-labelledby': 'intro-title' },
    h('div', { class: 'seal', 'aria-hidden': 'true' }, '✦'),
    h('h2', { class: 'intro__title', id: 'intro-title' }, 'Nuestra pequeña Navidad'),
    h('p', { class: 'intro__text' },
      'Esta Navidad, aunque cada uno comparta la Nochebuena con su familia, tendremos un pequeño lugar que nos pertenecerá solamente a nosotros.'),
    h('p', { class: 'intro__text' },
      'Escribiremos tres deseos cada uno, los sellaremos y, cuando ambas cartas estén cerradas, las abriremos. Cada uno elegirá en secreto un deseo del otro, dejará pistas si quiere, y nos encontraremos bajo el mismo árbol para descubrirlo frente a frente.'),
    h('div', { class: 'intro__actions' }, start, skip));
}

export function homeView(ctx) {
  const { state } = ctx;
  const stepIndex = currentStepIndex(state);
  const [title, text, link, label] = nextStep(state);
  const [character, message] = characterFor(state);
  const roles = Object.keys(state.progress).sort((a, b) =>
    (state.progress[b].is_me ? 1 : 0) - (state.progress[a].is_me ? 1 : 0));

  return fill(h('div', { class: 'home' }),
    state.me.intro_seen ? null : introSection(ctx),
    h('section', { class: 'home__welcome', 'aria-labelledby': 'home-greeting' },
      h('h1', { class: 'home__greeting', id: 'home-greeting', lang: 'de' }, state.me.greeting),
      h('p', { class: 'home__lead' }, 'Hay deseos que se escriben en cartas y otros que encuentran la manera de hacerse realidad.')),

    h('section', { class: 'next-step paper', 'aria-labelledby': 'next-title' },
      h('p', { class: 'next-step__kicker' }, 'Tu siguiente paso'),
      h('h2', { class: 'next-step__title', id: 'next-title' }, title),
      h('p', { class: 'next-step__text' }, text),
      link !== '/' ? h('a', { class: 'btn btn--primary', href: `#${link}` }, label) : null),

    h('div', { class: 'home__grid' },
      h('section', { class: 'panel', 'aria-labelledby': 'path-title' },
        h('p', { class: 'panel__kicker' }, 'Nuestro camino'),
        h('h2', { class: 'panel__title', id: 'path-title' }, STEPS[stepIndex]),
        h('ol', { class: 'stage-steps' },
          STEPS.map((stepLabel, index) => {
            const status = index < stepIndex ? 'done' : index === stepIndex ? 'current' : 'pending';
            return h('li', { 'data-state': status, 'aria-current': status === 'current' ? 'step' : null },
              h('span', {}, stepLabel),
              h('span', { class: 'stage-steps__state' },
                status === 'done' ? 'Completada' : status === 'current' ? 'En curso' : 'Pendiente'));
          }))),

      h('section', { class: 'panel', 'aria-labelledby': 'people-title' },
        h('p', { class: 'panel__kicker' }, 'Cómo vamos'),
        h('h2', { class: 'panel__title', id: 'people-title' }, 'Nuestro progreso'),
        state.partner ? null : h('p', { class: 'panel__text' }, 'Tu pareja todavía no ha sido registrada en esta experiencia.'),
        h('div', { class: 'people' }, roles.map((role) => personCard(state.progress[role]))),
        h('p', { class: 'panel__text' }, 'Aquí solo aparece lo que puede compartirse. Los secretos se quedan donde deben.')),
    ),
    characterNote(character, message),
  );
}

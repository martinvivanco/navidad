/**
 * Marco de las vistas de participante: cabecera con la cuenta y
 * navegación por secciones. En móvil la navegación es una barra inferior
 * táctil de cinco secciones; en escritorio, una fila bajo la cabecera.
 *
 *   Inicio · Cartas (mi carta / su carta) · Elección · Pistas · Encuentro
 *   (Encuentro incluye el acuerdo; tras la celebración pasa a «Recuerdo»).
 */
import { h } from '../ui.js';
import { icon } from '../icons.js';

export function navItems(state) {
  const revealed = Boolean(state.exchange.letters_revealed_at);
  const completed = Boolean(state.exchange.completed_at);
  const myStatus = state.progress[state.me.role]?.selection_status;
  const hasSelection = myStatus === 'confirmed' || myStatus === 'reopened';
  return [
    { path: '/', label: 'Inicio', short: 'Inicio', icon: 'home', match: ['/'] },
    { path: '/mi-carta', label: 'Nuestras cartas', short: 'Cartas', icon: 'quill', match: ['/mi-carta', '/su-carta'] },
    { path: '/eleccion', label: 'Mi elección secreta', short: 'Elección', icon: 'gift', locked: !revealed, match: ['/eleccion'] },
    { path: '/pistas', label: 'Rincón de las pistas', short: 'Pistas', icon: 'clue', locked: !revealed || !hasSelection && !completed, match: ['/pistas'] },
    completed
      ? { path: '/recuerdo', label: 'Nuestro recuerdo', short: 'Recuerdo', icon: 'star', match: ['/recuerdo', '/encuentro', '/acuerdo'] }
      : { path: '/encuentro', label: 'Nuestro encuentro', short: 'Encuentro', icon: 'calendar', match: ['/encuentro', '/acuerdo', '/recuerdo'] },
  ];
}

/** Selector «Mi carta / Su carta» dentro de la sección Cartas. */
function lettersSubnav(state, path) {
  const partner = state.partner?.display_name ?? 'mi pareja';
  const links = [
    ['/mi-carta', 'Mi carta'],
    ['/su-carta', `La carta de ${partner}`],
  ];
  return h('nav', { class: 'subnav', 'aria-label': 'Cartas' },
    links.map(([href, label]) => h('a', {
      class: `subnav__link${href === path ? ' is-current' : ''}`,
      href: `#${href}`,
      'aria-current': href === path ? 'page' : null,
    }, label)));
}

export function shell({ state, path, content, onSignOut }) {
  const signOut = h('button', { class: 'btn btn--ghost btn--small', type: 'button' }, 'Cerrar sesión');
  signOut.addEventListener('click', onSignOut);

  const nav = h('nav', { class: 'tabs', 'aria-label': 'Secciones' },
    h('ul', { class: 'tabs__list' },
      navItems(state).map((item) => {
        const exact = item.path === path;
        const inside = item.match.includes(path);
        return h('li', {},
          h('a', {
            class: `tabs__link${inside ? ' is-current' : ''}${item.locked ? ' is-locked' : ''}`,
            href: `#${item.path}`,
            'aria-current': exact ? 'page' : inside ? 'true' : null,
          },
          h('span', { class: 'tabs__icon' }, icon(item.locked ? 'lock' : item.icon)),
          h('span', { class: 'tabs__label tabs__label--short' }, item.short),
          h('span', { class: 'tabs__label tabs__label--long' }, item.label),
          item.locked ? h('span', { class: 'visually-hidden' }, ' (todavía bloqueada)') : null));
      })),
  );

  const isLetters = path === '/mi-carta' || path === '/su-carta';

  return h('div', { class: 'shell view-enter' },
    h('header', { class: 'shell__top' },
      h('a', { class: 'shell__brand', href: '#/' },
        'El arte de desear', h('small', { lang: 'de' }, state.exchange.edition_label)),
      h('div', { class: 'shell__account' },
        h('a', { class: 'btn btn--ghost btn--small', href: '#/clave' }, 'Contraseña'),
        signOut),
    ),
    nav,
    h('div', { class: 'shell__page' }, isLetters ? lettersSubnav(state, path) : null, content),
  );
}

/**
 * Marco de las vistas de participante: cabecera con la cuenta y
 * navegación por secciones. En móvil la navegación es una barra inferior
 * táctil; en escritorio, una fila bajo la cabecera.
 */
import { h } from '../ui.js';
import { icon } from '../icons.js';

export function navItems(state) {
  const revealed = Boolean(state.exchange.letters_revealed_at);
  const partner = state.partner?.display_name ?? 'mi pareja';
  return [
    { path: '/', label: 'Inicio', short: 'Inicio', icon: 'home' },
    { path: '/acuerdo', label: 'Nuestro acuerdo', short: 'Acuerdo', icon: 'calendar' },
    { path: '/mi-carta', label: 'Mi carta de deseos', short: 'Mi carta', icon: 'quill' },
    { path: '/su-carta', label: `La carta de ${partner}`, short: 'Su carta', icon: 'envelope' },
    { path: '/eleccion', label: 'Mi elección secreta', short: 'Elección', icon: 'gift', locked: !revealed },
  ];
}

export function shell({ state, path, content, onSignOut }) {
  const signOut = h('button', { class: 'btn btn--ghost btn--small', type: 'button' }, 'Cerrar sesión');
  signOut.addEventListener('click', onSignOut);

  const nav = h('nav', { class: 'tabs', 'aria-label': 'Secciones' },
    h('ul', { class: 'tabs__list' },
      navItems(state).map((item) => {
        const current = item.path === path;
        return h('li', {},
          h('a', {
            class: `tabs__link${current ? ' is-current' : ''}${item.locked ? ' is-locked' : ''}`,
            href: `#${item.path}`,
            'aria-current': current ? 'page' : null,
          },
          h('span', { class: 'tabs__icon' }, icon(item.locked ? 'lock' : item.icon)),
          h('span', { class: 'tabs__label tabs__label--short' }, item.short),
          h('span', { class: 'tabs__label tabs__label--long' }, item.label),
          item.locked ? h('span', { class: 'visually-hidden' }, ' (todavía bloqueada)') : null));
      })),
  );

  return h('div', { class: 'shell view-enter' },
    h('header', { class: 'shell__top' },
      h('a', { class: 'shell__brand', href: '#/' },
        'El arte de desear', h('small', { lang: 'de' }, state.exchange.edition_label)),
      h('div', { class: 'shell__account' },
        h('a', { class: 'btn btn--ghost btn--small', href: '#/clave' }, 'Contraseña'),
        signOut),
    ),
    nav,
    h('div', { class: 'shell__page' }, content),
  );
}

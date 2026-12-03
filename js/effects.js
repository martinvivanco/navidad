/**
 * Ceremonias breves para los momentos importantes (sellar la carta,
 * proteger el secreto). Son decorativas: el estado real ya se guardó en
 * el servidor antes de que empiecen. Con prefers-reduced-motion se
 * muestran sin animación.
 */
import { h } from './ui.js';

export function playCeremony({ variant = 'seal', title, message, actionLabel = 'Continuar', art: customArt = null }) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const button = h('button', { class: 'btn btn--gold', type: 'button' }, actionLabel);
    const sparkles = Array.from({ length: 8 }, () => h('span', { class: 'ceremony__sparkle', 'aria-hidden': 'true' }));
    const art = customArt
      ? h('div', { class: `ceremony__art ceremony__art--${variant}`, 'aria-hidden': 'true' }, customArt)
      : variant === 'secret'
      ? h('div', { class: 'ceremony__art ceremony__art--secret', 'aria-hidden': 'true' },
        h('div', { class: 'ceremony__box' }, h('div', { class: 'ceremony__ribbon' })),
        h('div', { class: 'seal ceremony__seal' }, '✦'),
        sparkles)
      : h('div', { class: 'ceremony__art', 'aria-hidden': 'true' },
        h('div', { class: 'ceremony__envelope' }, h('div', { class: 'ceremony__flap' })),
        h('div', { class: 'seal ceremony__seal' }, '✦'),
        sparkles);

    const overlay = h('div', {
      class: `ceremony ceremony--${variant}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ceremony-title',
    },
    h('div', { class: 'ceremony__inner' },
      art,
      h('h2', { class: 'ceremony__title', id: 'ceremony-title', tabindex: '-1' }, title),
      h('p', { class: 'ceremony__message' }, message),
      button));

    const close = () => {
      overlay.classList.add('is-leaving');
      setTimeout(() => {
        overlay.remove();
        document.removeEventListener('keydown', onKey);
        if (opener && opener.isConnected) opener.focus({ preventScroll: true });
        resolve();
      }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') close();
      if (event.key === 'Tab') { event.preventDefault(); button.focus(); }
    };
    button.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
    requestAnimationFrame(() => overlay.querySelector('#ceremony-title').focus({ preventScroll: true }));
  });
}

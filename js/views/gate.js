import { h, cloneTemplate } from '../ui.js';

/**
 * Composición común de las pantallas de acceso: portada a la izquierda
 * (arriba en móvil) y tarjeta de papel con sello de cera.
 */
export function gateLayout({ cardTitle, cardLead, content, footnote, single = false, heroHeading = true }) {
  const hero = single ? null : h('header', { class: 'gate__hero' },
    h('div', { class: 'gate__tree' }, cloneTemplate('tpl-tree')),
    h('p', { class: 'gate__eyebrow' }, 'El secreto bajo nuestro árbol'),
    h(heroHeading ? 'h1' : 'p', { class: 'gate__title' }, 'El arte de ', h('em', {}, 'desear')),
    h('p', { class: 'edition', lang: 'de' }, 'Weihnachten 2026'),
    h('p', { class: 'gate__phrase' },
      h('span', { class: 'gate__phrase-mark', 'aria-hidden': 'true' }, '« '),
      'Dos personas, seis deseos, dos secretos y un mismo árbol bajo el cual encontrarnos',
      h('span', { class: 'gate__phrase-mark', 'aria-hidden': 'true' }, ' »')),
    h('p', { class: 'gate__phrase gate__phrase--secondary' },
      'Hay deseos que se escriben en cartas y otros que encuentran la manera de hacerse realidad.'),
  );

  const card = h('section', { class: 'gate__card paper', 'aria-labelledby': 'gate-card-title' },
    h('div', { class: 'seal gate__seal', 'aria-hidden': 'true' }, '✦'),
    h(heroHeading && !single ? 'h2' : 'h1', { class: 'gate__card-title', id: 'gate-card-title' }, cardTitle),
    cardLead ? h('p', { class: 'gate__card-lead' }, cardLead) : null,
    content,
  );

  return h('div', { class: `gate view-enter${single ? ' gate--single' : ''}${heroHeading ? '' : ' gate--compact'}` },
    hero,
    h('div', { class: 'gate__side' },
      card,
      footnote ? h('p', { class: 'gate__footnote' }, footnote) : null,
    ),
  );
}

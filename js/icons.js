/** Iconos de línea (SVG en el DOM, sin archivos externos ni innerHTML). */
const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  home: ['M3.5 11 12 4l8.5 7', 'M5.5 9.5V20h5v-5.5h3V20h5V9.5'],
  calendar: ['M4 6.5h16V20H4z', 'M4 10.5h16', 'M8.5 3.5v5', 'M15.5 3.5v5'],
  quill: ['M5 19l3.5-.8L19 7.7 16.3 5 5.8 15.5z', 'M14.5 6.8l2.7 2.7', 'M4 21h16'],
  envelope: ['M3.5 6.5h17v11h-17z', 'M3.5 7.5 12 13.5l8.5-6'],
  gift: ['M4.5 11h15v9h-15z', 'M3.5 7.5h17V11h-17z', 'M12 7.5V20', 'M12 7.5C10.5 4 7 4 7 6s5 1.5 5 1.5', 'M12 7.5C13.5 4 17 4 17 6s-5 1.5-5 1.5'],
  lock: ['M6.5 11h11v9h-11z', 'M8.5 11V8.5a3.5 3.5 0 0 1 7 0V11'],
  up: ['M12 19V5', 'M6 11l6-6 6 6'],
  down: ['M12 5v14', 'M6 13l6 6 6-6'],
  edit: ['M5 19l3.5-.8L19 7.7 16.3 5 5.8 15.5z'],
  trash: ['M5 7h14', 'M9.5 7V4.5h5V7', 'M7 7l1 13h8l1-13'],
  image: ['M4 5.5h16v13H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15.5 9.5h.01'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5.5H4.5V6H10'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
};

export function icon(name, { size = 22, label } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', `icon icon--${name}`);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  }
  for (const d of PATHS[name] || []) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

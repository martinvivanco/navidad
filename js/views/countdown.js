/**
 * Cuenta regresiva hasta el encuentro, con la hora del servidor (no la del
 * dispositivo) y en hora de Lima. Los números cambian cada segundo solo
 * para la vista; el texto para lectores de pantalla se actualiza por
 * minuto y no es una región viva, para no interrumpir.
 */
import { h } from '../ui.js';
import { serverNow } from '../time.js';

const UNITS = [
  ['días', 'día', 86_400_000],
  ['horas', 'hora', 3_600_000],
  ['minutos', 'minuto', 60_000],
  ['segundos', 'segundo', 1000],
];

function spoken(parts) {
  const words = parts.slice(0, 3)
    .map((value, i) => (value ? `${value} ${value === 1 ? UNITS[i][1] : UNITS[i][0]}` : null))
    .filter(Boolean);
  if (!words.length) return 'Falta menos de un minuto.';
  const last = words.pop();
  return `Faltan ${words.length ? `${words.join(', ')} y ${last}` : last}.`;
}

export function countdown(targetIso, { arrivedText = 'Llegó el momento.' } = {}) {
  const target = Date.parse(targetIso);
  const cells = UNITS.map(([label]) => {
    const value = h('span', { class: 'countdown__value' }, '0');
    const unit = h('span', { class: 'countdown__label' }, label);
    return { value, unit, el: h('div', { class: 'countdown__cell' }, value, unit) };
  });
  const grid = h('div', { class: 'countdown__grid', 'aria-hidden': 'true' }, cells.map((c) => c.el));
  const arrived = h('p', { class: 'countdown__arrived', hidden: true }, arrivedText);
  const spokenText = h('p', { class: 'visually-hidden' });
  const el = h('div', { class: 'countdown' }, grid, arrived, spokenText);

  let wasConnected = false;
  const createdAt = Date.now();
  let lastSpoken = '';
  let timer = null;

  const tick = () => {
    if (el.isConnected) wasConnected = true;
    else if (wasConnected || Date.now() - createdAt > 10_000) { clearInterval(timer); return; }

    let rest = Math.max(0, target - serverNow());
    if (rest === 0) {
      grid.hidden = true;
      arrived.hidden = false;
      spokenText.textContent = '';
      clearInterval(timer);
      return;
    }
    const parts = UNITS.map(([, , ms]) => {
      const value = Math.floor(rest / ms);
      rest -= value * ms;
      return value;
    });
    parts.forEach((value, i) => {
      cells[i].value.textContent = String(value).padStart(i === 0 ? 1 : 2, '0');
      cells[i].unit.textContent = value === 1 ? UNITS[i][1] : UNITS[i][0];
    });
    const text = spoken(parts);
    if (text !== lastSpoken) { spokenText.textContent = text; lastSpoken = text; }
  };

  if (Number.isNaN(target)) return h('div', { class: 'countdown' });
  tick();
  timer = setInterval(tick, 1000);
  return el;
}

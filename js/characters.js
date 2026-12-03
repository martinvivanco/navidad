/**
 * Polar, Sapi y Copito. Sus fotografías viven en Storage privado
 * ({exchange_id}/shared/characters/{nombre}.webp), nunca en el repositorio
 * público. Si una imagen no existe o no carga, se muestra la inicial: la
 * interfaz nunca depende de que las imágenes estén subidas.
 */
import { h } from './ui.js';
import { signedImageUrl } from './images.js';

export const CHARACTERS = {
  Polar: { file: 'polar', role: 'Guardián del árbol' },
  Sapi: { file: 'sapi', role: 'Inspector de secretos' },
  Copito: { file: 'copito', role: 'Mensajero de los deseos' },
};

let exchangeId = null;
/** nombre → Promise<url|null>. Los fallos también se guardan: no se reintenta en bucle. */
const cache = new Map();

export function setCharacterExchange(id) {
  if (id === exchangeId) return;
  exchangeId = id;
  cache.clear();
}

function imageUrl(name) {
  const character = CHARACTERS[name];
  if (!exchangeId || !character) return Promise.resolve(null);
  if (!cache.has(name)) {
    const path = `${exchangeId}/shared/characters/${character.file}.webp`;
    cache.set(name, signedImageUrl(path).catch(() => null));
  }
  return cache.get(name);
}

/**
 * Retrato circular. Es decorativo (alt vacío): el nombre del personaje
 * siempre aparece en el texto que lo acompaña.
 */
export function characterAvatar(name, { size = 'm' } = {}) {
  const avatar = h('span', { class: `avatar avatar--${size}`, 'aria-hidden': 'true' },
    h('span', { class: 'avatar__initial' }, name[0]));
  imageUrl(name).then((url) => {
    if (!url) return;
    const img = h('img', { class: 'avatar__img', alt: '', decoding: 'async' });
    img.addEventListener('load', () => avatar.classList.add('has-image'), { once: true });
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = url;
    avatar.append(img);
  });
  return avatar;
}

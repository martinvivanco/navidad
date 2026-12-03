/**
 * Imágenes privadas: optimización en el navegador, subida a Storage y
 * URLs firmadas de corta duración para mostrarlas.
 *
 * - Se redimensionan a 1600 px como máximo y se convierten a WebP (o JPEG
 *   si el navegador no sabe codificar WebP). Así una foto de 6 MB de un
 *   teléfono queda en unos cientos de KB y cumple el límite del bucket.
 * - Cada subida usa un nombre nuevo (UUID): los archivos nunca se
 *   sobrescriben, y la política de Storage lo exige.
 * - La visibilidad la decide Storage (RLS), no este módulo.
 */
import { supabase } from './supabase-client.js';
import { AppError, toAppError } from './errors.js';
import { h } from './ui.js';

const BUCKET = 'christmas-private';
const MAX_DIMENSION = 1600;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_BYTES = 30 * 1024 * 1024;
const SIGNED_URL_SECONDS = 3600;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Prepara una imagen elegida por la persona. Devuelve { blob, ext, previewUrl }. */
export async function prepareImage(file) {
  if (!file || !file.type.startsWith('image/')) {
    throw new AppError('image_type', 'Elige un archivo de imagen (JPG, PNG, WebP o HEIC).');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new AppError('image_size', 'La imagen es demasiado grande. Elige una de menos de 30 MB.');
  }
  let loaded;
  try {
    loaded = await loadImage(file);
  } catch {
    throw new AppError('image_decode', 'No pudimos leer esa imagen en este navegador. Prueba con una foto JPG o PNG.');
  }
  const { img, url } = loaded;
  const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);

  let blob = await canvasToBlob(canvas, 'image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
  if (blob && blob.size > MAX_UPLOAD_BYTES) blob = await canvasToBlob(canvas, 'image/jpeg', 0.6);
  if (!blob || blob.size > MAX_UPLOAD_BYTES) {
    throw new AppError('image_size', 'No conseguimos reducir la imagen por debajo de 5 MB. Prueba con otra.');
  }
  return {
    blob,
    ext: blob.type === 'image/webp' ? 'webp' : 'jpg',
    previewUrl: URL.createObjectURL(blob),
  };
}

/** Sube una imagen preparada a la carpeta del participante. Devuelve la ruta. */
export async function uploadImage(state, kind, prepared) {
  const path = `${state.exchange.id}/${state.me.participant_id}/${kind}/${crypto.randomUUID()}.${prepared.ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, prepared.blob, {
    upsert: false,
    contentType: prepared.blob.type,
    cacheControl: '3600',
  });
  if (error) throw toAppError(error, 'No pudimos guardar la fotografía. Inténtalo nuevamente.');
  return path;
}

/** Borrado de mejor esfuerzo (imágenes que quedaron sin uso). */
export async function removeImage(path) {
  if (!path) return;
  try {
    await supabase.storage.from(BUCKET).remove([path]);
  } catch {
    // Una imagen huérfana no afecta al funcionamiento; se ignora.
  }
}

const signedCache = new Map();

export async function signedImageUrl(path) {
  if (!path) return null;
  const cached = signedCache.get(path);
  if (cached && cached.expires > Date.now() + 60_000) return cached.url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) return null;
  signedCache.set(path, { url: data.signedUrl, expires: Date.now() + SIGNED_URL_SECONDS * 1000 });
  return data.signedUrl;
}

/**
 * Figura con una imagen privada. Reserva el espacio desde el principio
 * (sin saltos de diseño) y la carga en cuanto se obtiene la URL firmada.
 */
export function privateImage(path, alt, className = '') {
  const img = h('img', { class: 'private-image__img', alt, loading: 'lazy', decoding: 'async' });
  const figure = h('figure', { class: `private-image is-loading ${className}`.trim() }, img);
  signedImageUrl(path).then((url) => {
    if (!url) {
      figure.classList.replace('is-loading', 'is-missing');
      figure.append(h('figcaption', { class: 'private-image__missing' }, 'La fotografía no está disponible ahora mismo.'));
      return;
    }
    img.addEventListener('load', () => figure.classList.remove('is-loading'), { once: true });
    img.addEventListener('error', () => figure.classList.replace('is-loading', 'is-missing'), { once: true });
    img.src = url;
  });
  return figure;
}

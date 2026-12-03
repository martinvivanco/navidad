/**
 * Selector de fotografía privada reutilizable (pistas y recuerdo).
 * La imagen se optimiza en el navegador al elegirla y solo se sube al
 * guardar; así un formulario abandonado no deja archivos en Storage.
 */
import { h } from '../ui.js';
import { icon } from '../icons.js';
import { prepareImage, uploadImage, removeImage, privateImage } from '../images.js';

export function photoPicker({ label, hint, current = null, alt = 'Fotografía actual', onChange, required = false }) {
  const photo = { current, pending: null, removed: false };
  const box = h('div', { class: 'photo-field__preview' });
  const status = h('p', { class: 'field__hint', role: 'status' });
  const error = h('p', { class: 'field__error', 'aria-live': 'polite' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
  const pick = h('button', { class: 'btn btn--ghost btn--small', type: 'button' }, icon('image', { size: 18 }), h('span', {}, 'Elegir fotografía'));
  const remove = h('button', { class: 'btn btn--ghost btn--small', type: 'button' }, 'Quitar fotografía');

  function render() {
    let preview = null;
    if (photo.pending) {
      preview = h('figure', { class: 'private-image' },
        h('img', { class: 'private-image__img', src: photo.pending.previewUrl, alt: 'Vista previa de la fotografía elegida' }));
    } else if (photo.current && !photo.removed) {
      preview = privateImage(photo.current, alt);
    }
    pick.lastChild.textContent = preview ? 'Cambiar fotografía' : 'Elegir fotografía';
    box.replaceChildren(...(preview ? [preview] : []));
    remove.hidden = !preview || required;
  }

  pick.addEventListener('click', () => fileInput.click());
  remove.addEventListener('click', () => {
    if (photo.pending) URL.revokeObjectURL(photo.pending.previewUrl);
    photo.pending = null;
    photo.removed = Boolean(photo.current);
    status.textContent = 'Fotografía quitada. Se aplicará al guardar.';
    render();
    onChange?.();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    error.textContent = '';
    status.textContent = 'Optimizando la imagen…';
    pick.disabled = true;
    try {
      const prepared = await prepareImage(file);
      if (photo.pending) URL.revokeObjectURL(photo.pending.previewUrl);
      photo.pending = prepared;
      photo.removed = false;
      status.textContent = `Imagen lista (${Math.round(prepared.blob.size / 1024)} KB). Se subirá al guardar.`;
      render();
      onChange?.();
    } catch (err) {
      status.textContent = '';
      error.textContent = err.message;
    } finally {
      pick.disabled = false;
    }
  });
  render();

  const el = h('div', { class: 'field photo-field' },
    h('p', { class: 'field__label' }, label),
    hint ? h('p', { class: 'field__hint' }, hint) : null,
    box, h('div', { class: 'photo-field__actions' }, pick, remove), status, error, fileInput);

  return {
    el,
    focus: () => pick.focus({ preventScroll: true }),
    setError: (message) => { error.textContent = message || ''; },
    hasPhoto: () => Boolean(photo.pending || (photo.current && !photo.removed)),
    /**
     * Sube la imagen nueva (si la hay) y devuelve { path, uploaded,
     * previous }: `path` es la ruta que debe guardarse; `previous`, la que
     * queda sin uso si la operación termina bien.
     */
    async commit(state, kind) {
      if (photo.pending) {
        const path = await uploadImage(state, kind, photo.pending);
        return { path, uploaded: path, previous: photo.current };
      }
      if (photo.removed) return { path: null, uploaded: null, previous: photo.current };
      return { path: photo.current, uploaded: null, previous: null };
    },
    /** Tras un fallo: borra lo subido para no dejar archivos huérfanos. */
    rollback(result) { if (result?.uploaded) removeImage(result.uploaded); },
    /** Tras un éxito: borra la imagen anterior que quedó sin uso. */
    cleanup(result) { if (result?.previous && result.previous !== result.path) removeImage(result.previous); },
  };
}

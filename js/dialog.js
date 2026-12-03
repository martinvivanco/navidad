/**
 * Diálogos modales accesibles sobre <dialog> nativo: foco atrapado,
 * Escape para cancelar y retorno del foco al elemento que lo abrió.
 *
 * Si se pasa onConfirm, la acción se ejecuta dentro del diálogo: mientras
 * trabaja, los botones quedan bloqueados; si falla, el error se muestra en
 * el propio diálogo y la persona puede reintentar o volver sin perder nada.
 */
import { h, setBusy, formAlert } from './ui.js';

let counter = 0;

export function isDialogOpen() {
  return Boolean(document.querySelector('dialog[open]'));
}

export function confirmDialog({
  title, body, confirmLabel = 'Confirmar', cancelLabel = 'Volver', tone = 'primary', onConfirm,
}) {
  return new Promise((resolve) => {
    const id = `dialog-title-${++counter}`;
    const opener = document.activeElement;
    const alert = formAlert();
    const cancel = h('button', { class: 'btn btn--ghost', type: 'button' }, cancelLabel);
    const confirm = h('button', { class: `btn btn--${tone === 'danger' ? 'primary' : tone}`, type: 'button' }, confirmLabel);
    let busy = false;

    const dialog = h('dialog', { class: 'dialog paper', 'aria-labelledby': id },
      h('div', { class: 'dialog__inner' },
        h('h2', { class: 'dialog__title', id }, title),
        h('div', { class: 'dialog__body' }, body),
        alert.el,
        h('div', { class: 'dialog__actions' }, cancel, confirm),
      ),
    );

    const finish = (result) => {
      dialog.close();
      dialog.remove();
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      resolve(result);
    };

    cancel.addEventListener('click', () => { if (!busy) finish(false); });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (!busy) finish(false);
    });
    confirm.addEventListener('click', async () => {
      if (!onConfirm) return finish(true);
      busy = true;
      alert.clear();
      cancel.disabled = true;
      setBusy(confirm, true);
      try {
        const result = await onConfirm();
        // Las RPC sin valor de retorno devuelven null o vacío: también es un éxito.
        finish(result && typeof result === 'object' ? result : true);
      } catch (error) {
        busy = false;
        cancel.disabled = false;
        setBusy(confirm, false);
        alert.show(error.message || 'No se pudo completar la acción.');
      }
    });

    document.body.append(dialog);
    dialog.showModal();
    // El foco inicial va al botón seguro (Volver), nunca a la acción.
    cancel.focus();
  });
}

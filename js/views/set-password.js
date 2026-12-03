import { h, passwordField, formAlert, setBusy, toast } from '../ui.js';
import { updatePassword, validateNewPassword } from '../auth.js';
import { config } from '../config.js';
import { gateLayout } from './gate.js';

const COPY = {
  invite: {
    title: 'Crea tu contraseña',
    lead: 'Te damos la bienvenida a nuestra pequeña Navidad. Elige una contraseña para volver cuando quieras.',
  },
  recovery: {
    title: 'Elige una nueva contraseña',
    lead: 'Tu enlace funcionó. Escribe una contraseña nueva para recuperar el acceso.',
  },
  temporary: {
    title: 'Elige tu contraseña definitiva',
    lead: 'Entraste con una contraseña temporal. Por seguridad, elige ahora una que solo tú conozcas.',
  },
  change: {
    title: 'Cambiar contraseña',
    lead: 'Elige una contraseña nueva para tu cuenta.',
  },
};

/**
 * #/clave — contraseña inicial (invitación), nueva (recuperación) o cambio
 * voluntario. Requiere sesión activa.
 */
export function setPasswordView({ mode, onDone, onSignOut }) {
  const copy = COPY[mode] || COPY.change;
  const password = passwordField({
    label: 'Nueva contraseña', name: 'new-password', autocomplete: 'new-password',
    hint: 'Una frase larga es más segura y más fácil de recordar que una contraseña complicada.',
  });
  const confirmation = passwordField({ label: 'Repite la contraseña', name: 'confirm-password', autocomplete: 'new-password' });
  const lengthItem = h('li', { 'data-ok': 'false' }, `Al menos ${config.minPasswordLength} caracteres`);
  const matchItem = h('li', { 'data-ok': 'false' }, 'Ambas contraseñas coinciden');
  const checklist = h('ul', { class: 'checklist', 'aria-label': 'Requisitos de la contraseña' }, lengthItem, matchItem);
  const alert = formAlert();
  const submit = h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, 'Guardar contraseña');

  const refreshChecks = () => {
    const checks = validateNewPassword(password.input.value, confirmation.input.value);
    lengthItem.dataset.ok = String(checks.length);
    matchItem.dataset.ok = String(checks.match);
    return checks;
  };
  password.input.addEventListener('input', refreshChecks);
  confirmation.input.addEventListener('input', refreshChecks);

  const form = h('form', { class: 'form', novalidate: true },
    alert.el, password.wrapper, confirmation.wrapper, checklist, submit);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alert.clear();
    const checks = refreshChecks();
    if (!checks.length) { password.setError(`Necesita al menos ${config.minPasswordLength} caracteres.`); password.input.focus(); return; }
    if (!checks.match) { confirmation.setError('Las contraseñas no coinciden.'); confirmation.input.focus(); return; }

    setBusy(submit, true, 'Guardando…');
    try {
      await updatePassword(password.input.value, confirmation.input.value);
      toast('Tu contraseña quedó guardada bajo llave.');
      await onDone();
    } catch (error) {
      alert.show(error.message);
      if (error.code === 'reauthentication_needed') {
        alert.el.append(' ', h('a', { href: '#/acceso' }, 'Pedir un enlace nuevo'));
      }
    } finally {
      if (submit.isConnected) setBusy(submit, false);
    }
  });

  const secondary = mode === 'change'
    ? h('a', { class: 'link-btn', href: '#/' }, 'Volver sin cambiarla')
    : h('button', { class: 'link-btn', type: 'button', onClick: onSignOut }, 'No soy yo · cerrar sesión');

  return gateLayout({
    cardTitle: copy.title,
    cardLead: copy.lead,
    content: h('div', {}, form, h('div', { class: 'gate__actions' }, secondary)),
    heroHeading: false,
  });
}

import { h, field, formAlert, setBusy, isEmail } from '../ui.js';
import { requestAccessLink } from '../auth.js';
import { gateLayout } from './gate.js';

const REASONS = {
  caducado: 'El enlace caducó o ya fue utilizado (cada enlace funciona una sola vez). Pide uno nuevo aquí.',
  invalido: 'No pudimos validar ese enlace. Pide uno nuevo aquí.',
  red: 'Nuestros mensajeros perdieron la señal al abrir tu enlace. Si sigue sin funcionar, pide uno nuevo.',
};

/**
 * #/acceso — solicitar un enlace para crear o restablecer la contraseña.
 * Sirve para la primera activación (si la invitación caducó) y para
 * recuperar el acceso. El mensaje de éxito es siempre el mismo, exista o
 * no el correo, para no revelar quién participa.
 */
export function accessLinkView({ reason }) {
  const email = field({ label: 'Correo electrónico', type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email' });
  const alert = formAlert();
  const submit = h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, 'Enviar enlace');
  if (REASONS[reason]) alert.show(REASONS[reason], 'info');

  const form = h('form', { class: 'form', novalidate: true }, alert.el, email.wrapper, submit);
  const container = h('div', {}, form,
    h('div', { class: 'gate__actions' }, h('a', { class: 'link-btn', href: '#/entrar' }, 'Volver a la entrada')));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alert.clear();
    if (!isEmail(email.input.value)) {
      email.setError('Escribe un correo válido.');
      email.input.focus();
      return;
    }
    setBusy(submit, true, 'Enviando…');
    try {
      await requestAccessLink(email.input.value);
      const done = h('div', { class: 'form' },
        h('p', { class: 'form__alert form__alert--success', role: 'status', tabindex: '-1' },
          'Si este correo pertenece a nuestra historia, Copito ya va en camino con un enlace. ',
          'Revisa tu bandeja de entrada y la carpeta de spam. El enlace solo puede usarse una vez. ',
          'Si no llega en unos minutos, avisa a quien te invitó.'),
        h('a', { class: 'btn btn--ghost btn--block', href: '#/entrar' }, 'Volver a la entrada'),
      );
      container.replaceChildren(done);
      done.firstElementChild.focus();
    } catch (error) {
      alert.show(error.message);
      setBusy(submit, false);
    }
  });

  return gateLayout({
    cardTitle: 'Recibir un enlace de acceso',
    cardLead: 'Si es tu primera vez o no recuerdas tu contraseña, te enviaremos un enlace para crear una nueva.',
    content: container,
    heroHeading: false,
  });
}

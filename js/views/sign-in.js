import { h, field, passwordField, formAlert, setBusy, isEmail } from '../ui.js';
import { signIn } from '../auth.js';
import { gateLayout } from './gate.js';

/**
 * #/entrar — inicio de sesión con correo y contraseña.
 * onSignedIn decide a dónde ir (la autorización la valida la base de datos).
 */
export function signInView({ notice, onSignedIn }) {
  const email = field({ label: 'Correo electrónico', type: 'email', name: 'email', autocomplete: 'username', inputmode: 'email' });
  const password = passwordField({ label: 'Contraseña', name: 'password', autocomplete: 'current-password' });
  const alert = formAlert();
  const submit = h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, 'Entrar');

  if (notice) alert.show(notice.message, notice.tone || 'info');

  const form = h('form', { class: 'form', novalidate: true },
    alert.el,
    email.wrapper,
    password.wrapper,
    submit,
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alert.clear();
    let valid = true;
    if (!isEmail(email.input.value)) { email.setError('Escribe un correo válido.'); valid = false; }
    if (!password.input.value) { password.setError('Escribe tu contraseña.'); valid = false; }
    if (!valid) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }

    setBusy(submit, true, 'Abriendo…');
    try {
      await signIn(email.input.value, password.input.value);
      await onSignedIn();
    } catch (error) {
      alert.show(error.message);
      password.input.value = '';
      password.input.focus();
    } finally {
      if (submit.isConnected) setBusy(submit, false);
    }
  });

  const content = h('div', {},
    form,
    h('div', { class: 'gate__actions' },
      h('a', { class: 'link-btn', href: '#/acceso' }, '¿Primera vez o no recuerdas tu contraseña?'),
    ),
  );

  return gateLayout({
    cardTitle: 'Abrir la puerta',
    cardLead: 'Entra con tu correo y tu contraseña.',
    content,
    footnote: [h('span', {}, 'Polar'), ' custodia la entrada. ', h('span', {}, 'Sapi'), ' vigila que nadie más la cruce.'],
  });
}

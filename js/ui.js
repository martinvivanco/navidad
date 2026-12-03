/**
 * Utilidades de interfaz.
 *
 * Seguridad: todo el contenido se inserta con textContent / nodos de
 * texto. No se usa innerHTML con datos, y h() rechaza atributos peligrosos.
 */

const FORBIDDEN_PROPS = new Set(['innerHTML', 'outerHTML', 'style', 'srcdoc']);

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (FORBIDDEN_PROPS.has(key) || /^on[A-Z]?[a-z]+$/.test(key) && typeof value !== 'function') {
      throw new Error(`Propiedad no permitida: ${key}`);
    }
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'href' && !isSafeHref(value)) throw new Error('Enlace no permitido');
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  appendChildren(el, children);
  return el;
}

function appendChildren(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Solo rutas internas (#/…) o enlaces https externos. */
export function isSafeHref(value) {
  const href = String(value);
  if (href.startsWith('#/')) return true;
  try {
    return new URL(href).protocol === 'https:';
  } catch {
    return false;
  }
}

export function cloneTemplate(id) {
  const template = document.getElementById(id);
  return template.content.firstElementChild.cloneNode(true);
}

/** Reemplaza el contenido de la vista y mueve el foco al encabezado. */
export function mount(root, view) {
  root.replaceChildren(view);
  root.setAttribute('aria-busy', 'false');
  const heading = view.querySelector('h1');
  const target = heading || root;
  if (heading) heading.setAttribute('tabindex', '-1');
  requestAnimationFrame(() => target.focus({ preventScroll: true }));
  window.scrollTo({ top: 0 });
}

let toastTimer = null;
export function toast(message, { tone = 'info', duration = 5200 } = {}) {
  const region = document.getElementById('toasts');
  if (!region) return;
  const item = h('div', { class: `toast${tone === 'error' ? ' toast--error' : ''}` }, message);
  region.replaceChildren(item);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => item.remove(), duration);
}

/** Estado de carga de un botón sin perder su texto accesible. */
export function setBusy(button, busy, busyLabel = 'Un momento…') {
  if (busy) {
    button.dataset.label = button.textContent;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.replaceChildren(h('span', { class: 'btn__spinner', 'aria-hidden': 'true' }), busyLabel);
  } else {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    if (button.dataset.label) button.textContent = button.dataset.label;
  }
}

let fieldCounter = 0;

/** Campo con etiqueta asociada, pista y mensaje de error accesibles. */
export function field({ label, type = 'text', name, autocomplete, hint, required = true, inputmode, value = '' }) {
  const id = `f-${name}-${++fieldCounter}`;
  const hintId = hint ? `${id}-hint` : null;
  const errorId = `${id}-error`;
  const input = h('input', {
    class: 'field__input',
    id, name, type, autocomplete, inputmode,
    required,
    spellcheck: type === 'email' ? 'false' : null,
    autocapitalize: type === 'email' ? 'none' : null,
    'aria-describedby': [hintId, errorId].filter(Boolean).join(' '),
  });
  input.value = value;
  const error = h('p', { class: 'field__error', id: errorId, 'aria-live': 'polite' });
  const control = h('div', { class: 'field__control' }, input);
  const wrapper = h('div', { class: 'field' },
    h('label', { class: 'field__label', for: id }, label),
    hint ? h('p', { class: 'field__hint', id: hintId }, hint) : null,
    control,
    error,
  );
  const setError = (message) => {
    error.textContent = message || '';
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  input.addEventListener('input', () => setError(''));
  return { wrapper, input, control, setError };
}

/** Campo de contraseña con botón Mostrar/Ocultar. */
export function passwordField(options) {
  const f = field({ ...options, type: 'password' });
  f.input.classList.add('field__input--with-toggle');
  const toggle = h('button', {
    class: 'field__toggle', type: 'button', 'aria-pressed': 'false', 'aria-controls': f.input.id,
  }, 'Mostrar');
  toggle.addEventListener('click', () => {
    const show = f.input.type === 'password';
    f.input.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Ocultar' : 'Mostrar';
    toggle.setAttribute('aria-pressed', String(show));
  });
  f.control.append(toggle);
  return f;
}

/**
 * Mensaje de formulario. Al mostrarse se desplaza a la vista: en móvil el
 * botón suele estar al final y el mensaje arriba, fuera de la pantalla.
 */
export function formAlert() {
  const el = h('p', { class: 'form__alert', role: 'alert' });
  return {
    el,
    show(message, tone = 'error') {
      el.className = `form__alert${tone === 'error' ? '' : ` form__alert--${tone}`}`;
      el.setAttribute('role', tone === 'error' ? 'alert' : 'status');
      el.textContent = message;
      revealIfHidden(el);
    },
    clear() { el.textContent = ''; },
  };
}

/** Desplaza un elemento a la vista solo si está fuera de la pantalla. */
export function revealIfHidden(el, block = 'center') {
  requestAnimationFrame(() => {
    if (!el.isConnected) return;
    const rect = el.getBoundingClientRect();
    const tabbar = document.querySelector('.tabs');
    const bottomLimit = window.innerHeight - (tabbar && getComputedStyle(tabbar).position === 'fixed' ? tabbar.offsetHeight : 0);
    if (rect.top < 0 || rect.bottom > bottomLimit) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block, behavior: smooth ? 'smooth' : 'auto' });
    }
  });
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isEmail(value) {
  return EMAIL_PATTERN.test(String(value).trim());
}

export function formatDateTime(iso, timeZone = 'America/Lima') {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'long', timeStyle: 'short', timeZone,
  }).format(new Date(iso));
}

export function formatPEN(amount) {
  if (amount == null) return '';
  return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(Number(amount));
}

/** Área de texto con etiqueta, pista, contador y error accesibles. */
export function textareaField({ label, name, hint, maxlength = 1000, rows = 4, value = '', required = false }) {
  const id = `f-${name}-${++fieldCounter}`;
  const hintId = hint ? `${id}-hint` : null;
  const errorId = `${id}-error`;
  const countId = `${id}-count`;
  const input = h('textarea', {
    class: 'field__input field__textarea', id, name, rows: String(rows), maxlength: String(maxlength),
    required, 'aria-describedby': [hintId, countId, errorId].filter(Boolean).join(' '),
  });
  input.value = value ?? '';
  const count = h('p', { class: 'field__count', id: countId, 'aria-live': 'off' });
  const updateCount = () => { count.textContent = `${input.value.length} / ${maxlength}`; };
  updateCount();
  const error = h('p', { class: 'field__error', id: errorId, 'aria-live': 'polite' });
  const wrapper = h('div', { class: 'field' },
    h('label', { class: 'field__label', for: id }, label),
    hint ? h('p', { class: 'field__hint', id: hintId }, hint) : null,
    input, count, error);
  const setError = (message) => {
    error.textContent = message || '';
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  input.addEventListener('input', () => { setError(''); updateCount(); });
  return { wrapper, input, setError, updateCount };
}

/** Reemplaza el contenido ignorando null/false (append(null) insertaría el texto «null»). */
export function fill(el, ...nodes) {
  el.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false));
  return el;
}

/** Acepta «tienda.com/x» y lo convierte en https://; rechaza otros protocolos. */
export function normalizeUrl(value) {
  const v = String(value ?? '').trim();
  if (!v) return { value: '' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) {
    return /^[^\s/]+\.[^\s/]+/.test(v) ? { value: `https://${v}` } : { error: 'Ese enlace no parece válido.' };
  }
  if (!/^https:\/\/[^\s<>"]+$/i.test(v)) return { error: 'El enlace debe empezar por https:// (conexión segura).' };
  return { value: v };
}

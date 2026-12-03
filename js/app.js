/**
 * El arte de desear · arranque y orquestación de vistas.
 *
 * Flujo de acceso:
 *   1. Si la URL trae el retorno de un enlace de correo (invitación o
 *      recuperación), se procesa y se limpia antes que nada.
 *   2. Las rutas tienen un nivel de acceso: guest, any, session, participant.
 *   3. "participant" se resuelve preguntando a la base de datos
 *      (christmas_get_state): solo los UUID registrados en
 *      christmas_participants obtienen authorized=true. Una cuenta válida de
 *      otra app del proyecto se cierra y ve la "puerta privada".
 */
import { startRouter, navigate, currentRoute } from './router.js';
import {
  readAuthCallback, completeAuthCallback, getSession, signOut, onAuthChange, pendingPasswordSetup,
  requirePasswordChange,
} from './auth.js';
import { fetchState, subscribeToPulse, acknowledgePasswordChange } from './api.js';
import { config, isTestEdition } from './config.js';
import { h, mount, toast, setBusy } from './ui.js';
import { isDialogOpen } from './dialog.js';
import { AppError, NETWORK_MESSAGE } from './errors.js';
import { syncServerClock } from './time.js';
import { setCharacterExchange } from './characters.js';
import { shell } from './views/shell.js';
import { signInView } from './views/sign-in.js';
import { accessLinkView } from './views/access-link.js';
import { setPasswordView } from './views/set-password.js';
import { privateDoorView } from './views/private-door.js';
import { homeView } from './views/home.js';
import { gateLayout } from './views/gate.js';

const root = document.getElementById('app');

const ROUTES = {
  '/entrar': 'guest',
  '/acceso': 'any',
  '/privado': 'any',
  '/clave': 'session',
  '/': 'participant',
  '/acuerdo': 'participant',
  '/mi-carta': 'participant',
  '/su-carta': 'participant',
  '/eleccion': 'participant',
  '/pistas': 'participant',
  '/encuentro': 'participant',
  '/recuerdo': 'participant',
};

/**
 * Vistas de participante: reciben un contexto y devuelven (o prometen) un
 * elemento. El inicio va en el paquete inicial; el resto se carga la
 * primera vez que se visita (import dinámico) y queda en caché.
 */
const VIEW_LOADERS = {
  '/acuerdo': [() => import('./views/configuration.js'), 'configurationView'],
  '/mi-carta': [() => import('./views/my-letter.js'), 'myLetterView'],
  '/su-carta': [() => import('./views/partner-letter.js'), 'partnerLetterView'],
  '/eleccion': [() => import('./views/selection.js'), 'selectionView'],
  '/pistas': [() => import('./views/clues.js'), 'cluesView'],
  '/encuentro': [() => import('./views/encounter.js'), 'encounterView'],
  '/recuerdo': [() => import('./views/memories.js'), 'memoriesView'],
};
const lazyView = ([load, name]) => async (ctx) => {
  let module;
  try {
    module = await load();
  } catch (cause) {
    // Sin conexión, el módulo de la vista no llega: mensaje comprensible y reintento.
    throw new AppError('network', NETWORK_MESSAGE, { cause, network: true });
  }
  return module[name](ctx);
};
const PARTICIPANT_VIEWS = {
  '/': homeView,
  '/acuerdo': lazyView(VIEW_LOADERS['/acuerdo']),
  '/mi-carta': lazyView(VIEW_LOADERS['/mi-carta']),
  '/su-carta': lazyView(VIEW_LOADERS['/su-carta']),
  '/eleccion': lazyView(VIEW_LOADERS['/eleccion']),
  '/pistas': lazyView(VIEW_LOADERS['/pistas']),
  '/encuentro': lazyView(VIEW_LOADERS['/encuentro']),
  '/recuerdo': lazyView(VIEW_LOADERS['/recuerdo']),
};

/** Cada cuánto se comprueba en silencio si el estado cambió (pistas programadas, cambio de día). */
const QUIET_CHECK_MS = 60_000;

let session = null;
let renderToken = 0;
let notice = null;
let deliberateSignOut = false;
let stopPulse = null;
let pulseExchangeId = null;
let pulseTimer = null;
/** Vista actual: si tiene un formulario a medias, la actualización en vivo espera. */
let currentGuard = null;
let pendingLiveUpdate = false;
/** Huella del último estado mostrado (sin server_now) para no redibujar sin cambios. */
let lastSignature = null;
let quietTimer = null;

function takeNotice() {
  const value = notice;
  notice = null;
  return value;
}

function stopLiveSync() {
  stopPulse?.();
  stopPulse = null;
  pulseExchangeId = null;
  clearTimeout(pulseTimer);
}

function ensureLiveSync(exchangeId) {
  if (stopPulse && pulseExchangeId === exchangeId) return;
  stopLiveSync();
  pulseExchangeId = exchangeId;
  stopPulse = subscribeToPulse(exchangeId, () => {
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(refreshQuietly, 300);
  });
}

async function doSignOut() {
  deliberateSignOut = true;
  stopLiveSync();
  await signOut();
  session = null;
  notice = { message: 'Has cerrado sesión. Polar cuidará el árbol hasta tu regreso.', tone: 'success' };
  navigate('/entrar', { replace: true });
}

async function handleRoute(route) {
  const token = ++renderToken;
  const access = ROUTES[route.path];
  if (!access) return navigate('/', { replace: true });
  if (access !== 'participant') stopLiveSync();
  currentGuard = null;

  if (access === 'guest' && session) return navigate('/', { replace: true });
  if ((access === 'session' || access === 'participant') && !session) return navigate('/entrar', { replace: true });
  if (access === 'participant' && pendingPasswordSetup()) return navigate('/clave', { replace: true });

  switch (route.path) {
    case '/entrar':
      return mount(root, signInView({
        notice: takeNotice(),
        onSignedIn: async () => {
          session = await getSession();
          navigate('/');
        },
      }));
    case '/acceso':
      return mount(root, accessLinkView({ reason: route.params.get('motivo') }));
    case '/privado':
      return mount(root, privateDoorView());
    case '/clave':
      return mount(root, setPasswordView({
        mode: pendingPasswordSetup() || 'change',
        onDone: afterPasswordChange,
        onSignOut: doSignOut,
      }));
    default:
      return renderParticipant(route, token, { initial: true });
  }
}

function stateSignature(state) {
  if (!state) return null;
  const { server_now: _ignored, ...rest } = state;
  return JSON.stringify(rest);
}

async function renderParticipant(route, token, { initial = false, fresh = false, preloaded = null } = {}) {
  if (initial) root.setAttribute('aria-busy', 'true');
  let state;
  try {
    state = preloaded ?? await fetchState({ fresh });
  } catch (error) {
    if (token !== renderToken) return;
    if (error.code === 'session_expired' || error.code === 'not_authenticated') {
      notice = { message: 'Tu sesión terminó. Vuelve a entrar para continuar.', tone: 'info' };
      deliberateSignOut = true;
      await signOut();
      session = null;
      return navigate('/entrar', { replace: true });
    }
    if (initial) mount(root, errorView(error.message, () => renderParticipant(currentRoute(), ++renderToken, { initial: true })));
    else toast(error.message, { tone: 'error' });
    return;
  }
  if (token !== renderToken) return;

  if (state?.authorized && state.me.password_change_required) {
    requirePasswordChange();
    return navigate('/clave', { replace: true });
  }
  if (!state?.authorized) {
    deliberateSignOut = true;
    stopLiveSync();
    await signOut();
    session = null;
    return navigate('/privado', { replace: true });
  }

  syncServerClock(state.server_now);
  setCharacterExchange(state.exchange.id);
  ensureLiveSync(state.exchange.id);
  const guard = { dirty: false };
  const ctx = {
    state,
    route,
    guard,
    toast,
    navigate: (path) => navigate(path),
    refresh: ({ focus = false } = {}) => renderParticipant(currentRoute(), ++renderToken, { initial: focus, fresh: true }),
  };

  let content;
  try {
    content = await PARTICIPANT_VIEWS[route.path](ctx);
  } catch (error) {
    if (token !== renderToken) return;
    if (initial) mount(root, errorView(error.message || 'No pudimos cargar esta sección.', () => renderParticipant(currentRoute(), ++renderToken, { initial: true })));
    else toast(error.message, { tone: 'error' });
    return;
  }
  if (token !== renderToken) return;

  const view = shell({ state, path: route.path, content, onSignOut: doSignOut });
  currentGuard = guard;
  pendingLiveUpdate = false;
  lastSignature = stateSignature(state);
  if (initial) {
    mount(root, view);
  } else {
    // Actualización en vivo: sin animación, sin mover el foco ni el scroll.
    const scroll = window.scrollY;
    view.classList.remove('view-enter');
    root.replaceChildren(view);
    root.setAttribute('aria-busy', 'false');
    window.scrollTo({ top: scroll });
  }
  maybeCelebrate(state).catch((error) => console.warn('maybeCelebrate', error));
  prefetchViews();
}

/**
 * Tras mostrar la primera vista, el navegador descarga en un momento de
 * calma el resto de secciones: la navegación posterior es inmediata y
 * sigue funcionando si la conexión se corta un momento.
 */
let viewsPrefetched = false;
function prefetchViews() {
  if (viewsPrefetched) return;
  viewsPrefetched = true;
  const run = () => Object.values(VIEW_LOADERS).forEach(([load]) => load().catch(() => {}));
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

/**
 * Revelación final: la primera vez que este dispositivo ve el intercambio
 * completado (venga de la propia confirmación o de la de la pareja en
 * vivo), el árbol se ilumina. Se recuerda por intercambio y fecha.
 */
async function maybeCelebrate(state) {
  const completedAt = state.exchange.completed_at;
  if (!completedAt) return;
  const key = `el-arte-de-desear.final-seen.${state.exchange.id}.${state.me.participant_id}`;
  try {
    if (localStorage.getItem(key) === completedAt) return;
    localStorage.setItem(key, completedAt);
  } catch {
    return;
  }
  const [{ playCeremony }, { treeArt, treeModel }] = await Promise.all([import('./effects.js'), import('./tree.js')]);
  playCeremony({
    variant: 'tree',
    art: treeArt(treeModel(state), { celebrate: true }),
    title: 'Nuestra pequeña Navidad',
    message: 'Algunos regalos terminan cuando se abre el envoltorio. Otros apenas comienzan a convertirse en recuerdos.',
    actionLabel: currentRoute().path === '/recuerdo' ? 'Ver nuestro recuerdo' : 'Continuar',
  });
}

/**
 * Tras guardar una contraseña nueva: si la base de datos la tenía marcada
 * como temporal, se confirma el cambio. Un fallo aquí no bloquea: en el
 * siguiente acceso se volvería a pedir el cambio.
 */
async function afterPasswordChange() {
  try {
    const state = await fetchState();
    if (state?.authorized && state.me.password_change_required) {
      await acknowledgePasswordChange(state.exchange.id);
    }
  } catch (error) {
    console.warn('acknowledgePasswordChange', error);
  }
  navigate('/');
}

/**
 * Actualización en vivo (Realtime, volver a la pestaña, recuperar la
 * conexión). Si la persona está escribiendo o tiene un diálogo abierto, no
 * se toca la vista: se avisa una vez y se aplicará en la siguiente
 * navegación o al guardar.
 */
function refreshQuietly(preloaded = null) {
  if (!session || ROUTES[currentRoute().path] !== 'participant') return;
  if (currentGuard?.dirty || isDialogOpen() || document.querySelector('.ceremony')) {
    if (!pendingLiveUpdate) toast('Copito trae novedades. Se mostrarán cuando termines lo que estás haciendo.');
    pendingLiveUpdate = true;
    return;
  }
  renderParticipant(currentRoute(), ++renderToken, { initial: false, fresh: !preloaded, preloaded });
}

/**
 * Comprobación silenciosa: pide el estado y solo redibuja si cambió algo
 * compartible. Así aparecen las pistas programadas (que no emiten ninguna
 * señal en tiempo real) y el cambio de etapa del día del encuentro.
 */
async function checkForChanges() {
  if (!session || document.visibilityState !== 'visible' || !navigator.onLine) return;
  if (ROUTES[currentRoute().path] !== 'participant' || !lastSignature) return;
  try {
    const state = await fetchState({ fresh: true });
    if (!state?.authorized) return;
    syncServerClock(state.server_now);
    if (stateSignature(state) !== lastSignature) refreshQuietly(state);
  } catch {
    // Sin conexión o sesión caducada: el siguiente intento o la navegación lo resolverán.
  }
}

function startQuietChecks() {
  clearInterval(quietTimer);
  quietTimer = setInterval(checkForChanges, QUIET_CHECK_MS);
}

function errorView(message, onRetry) {
  const retry = h('button', { class: 'btn btn--primary btn--block', type: 'button' }, 'Reintentar');
  retry.addEventListener('click', () => { setBusy(retry, true); onRetry(); });
  const out = h('button', { class: 'link-btn', type: 'button', onClick: doSignOut }, 'Cerrar sesión');
  return gateLayout({
    single: true,
    cardTitle: 'Algo se interpuso en el camino',
    cardLead: message,
    content: h('div', { class: 'form' }, retry, h('div', { class: 'gate__actions' }, out)),
  });
}

function setupConnectionBanner() {
  const banner = document.getElementById('connection-banner');
  const update = () => { banner.hidden = navigator.onLine; };
  window.addEventListener('online', () => { update(); refreshQuietly(); });
  window.addEventListener('offline', update);
  update();
}

function setupSkipLink() {
  document.querySelector('[data-skip-to-main]')?.addEventListener('click', () => {
    const target = root.querySelector('h1') || root;
    target.setAttribute('tabindex', '-1');
    target.focus();
  });
}

function setupEditionBadge() {
  if (!isTestEdition) return;
  document.body.prepend(h('p', { class: 'edition-badge', role: 'note' }, `Edición de prueba · ${config.exchangeSlug}`));
}

/**
 * En móvil, la barra de navegación inferior se oculta mientras se escribe:
 * así el teclado virtual no la empuja sobre los campos ni sobre los
 * botones de guardar.
 */
function setupTypingMode() {
  const isField = (el) => el instanceof HTMLElement && el.matches('input:not([type=radio]):not([type=checkbox]):not([type=file]), textarea, select');
  document.addEventListener('focusin', (event) => {
    if (isField(event.target)) document.body.classList.add('is-typing');
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!isField(document.activeElement)) document.body.classList.remove('is-typing');
    }, 50);
  });
}

/**
 * Protección contra clickjacking: GitHub Pages no permite enviar la
 * cabecera frame-ancestors, así que si la página se carga dentro de un
 * marco de otro sitio no se muestra nada interactivo.
 */
function isFramed() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function boot() {
  if (isFramed()) {
    mount(root, gateLayout({
      single: true,
      cardTitle: 'Esta experiencia solo se abre directamente',
      cardLead: 'Por seguridad no puede mostrarse dentro de otra página.',
      content: h('a', { class: 'btn btn--primary btn--block', href: '#/', target: '_top' }, 'Abrir El arte de desear'),
    }));
    return;
  }
  setupEditionBadge();
  setupTypingMode();
  setupConnectionBanner();
  setupSkipLink();

  let initialPath = null;
  const callback = readAuthCallback();
  if (callback) {
    const result = await completeAuthCallback(callback);
    if (!result.ok) {
      initialPath = `/acceso?motivo=${{ expired: 'caducado', network: 'red' }[result.reason] || 'invalido'}`;
    } else {
      initialPath = result.type === 'invite' || result.type === 'recovery' ? '/clave' : '/';
    }
  }

  try {
    session = await getSession();
  } catch {
    session = null;
  }

  onAuthChange((event, newSession) => {
    session = newSession;
    if (event !== 'SIGNED_OUT') return;
    stopLiveSync();
    const wasDeliberate = deliberateSignOut;
    deliberateSignOut = false;
    if (wasDeliberate) return;
    // Sesión caducada o cerrada en otra pestaña: no se ejecutan llamadas a
    // Supabase dentro del callback (recomendación de supabase-js).
    setTimeout(() => {
      const path = currentRoute().path;
      if (ROUTES[path] === 'participant' || ROUTES[path] === 'session') {
        notice = { message: 'Tu sesión terminó. Vuelve a entrar para continuar.', tone: 'info' };
        navigate('/entrar', { replace: true });
      }
    }, 0);
  });

  if (initialPath) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${initialPath}`);
  }

  document.addEventListener('visibilitychange', () => {
    // Al volver a la pestaña se redibuja siempre: en móvil, la conexión en
    // tiempo real suele cortarse en segundo plano y pudo perder avisos.
    if (document.visibilityState === 'visible') refreshQuietly();
  });
  startQuietChecks();

  startRouter(handleRoute);
}

boot().catch((error) => {
  console.error(error);
  mount(root, errorView('No pudimos preparar la experiencia. Recarga la página para intentarlo de nuevo.', () => window.location.reload()));
});

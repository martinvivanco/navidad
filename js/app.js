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
import { fetchState, markIntroSeen, subscribeToPulse, acknowledgePasswordChange } from './api.js';
import { config, isTestEdition } from './config.js';
import { h, mount, toast, setBusy } from './ui.js';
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
};

let session = null;
let renderToken = 0;
let notice = null;
let deliberateSignOut = false;
let stopPulse = null;
let pulseTimer = null;

function takeNotice() {
  const value = notice;
  notice = null;
  return value;
}

function stopLiveSync() {
  stopPulse?.();
  stopPulse = null;
  clearTimeout(pulseTimer);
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
  if (route.path !== '/') stopLiveSync();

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
    case '/':
      return renderHome(token, { initial: true });
    default:
      return undefined;
  }
}

async function renderHome(token, { initial = false } = {}) {
  if (initial) root.setAttribute('aria-busy', 'true');
  let state;
  try {
    state = await fetchState();
  } catch (error) {
    if (token !== renderToken) return;
    if (error.code === 'session_expired' || error.code === 'not_authenticated') {
      notice = { message: 'Tu sesión terminó. Vuelve a entrar para continuar.', tone: 'info' };
      deliberateSignOut = true;
      await signOut();
      session = null;
      return navigate('/entrar', { replace: true });
    }
    if (initial) mount(root, errorView(error.message, () => renderHome(++renderToken, { initial: true })));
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

  const view = homeView(state, {
    onSignOut: doSignOut,
    onDismissIntro: async () => {
      try {
        await markIntroSeen(state.exchange.id);
      } catch (error) {
        toast(error.message, { tone: 'error' });
      }
      renderHome(++renderToken, { initial: true });
    },
  });

  if (initial) {
    mount(root, view);
  } else {
    // Actualización en vivo: sin animación y sin mover el foco.
    view.classList.remove('view-enter');
    root.replaceChildren(view);
  }

  if (!stopPulse) {
    stopPulse = subscribeToPulse(state.exchange.id, () => {
      clearTimeout(pulseTimer);
      pulseTimer = setTimeout(refreshHomeQuietly, 300);
    });
  }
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

function refreshHomeQuietly() {
  if (session && currentRoute().path === '/') renderHome(++renderToken, { initial: false });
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
  window.addEventListener('online', () => { update(); refreshHomeQuietly(); });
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
  document.body.append(h('p', { class: 'edition-badge', role: 'note' }, `Edición de prueba · ${config.exchangeSlug}`));
}

async function boot() {
  setupEditionBadge();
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
    if (document.visibilityState === 'visible') refreshHomeQuietly();
  });

  startRouter(handleRoute);
}

boot().catch((error) => {
  console.error(error);
  mount(root, errorView('No pudimos preparar la experiencia. Recarga la página para intentarlo de nuevo.', () => window.location.reload()));
});

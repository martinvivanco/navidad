/**
 * Enrutador por hash, compatible con GitHub Pages (/navidad/) y con la
 * recarga directa de cualquier vista: #/entrar, #/acceso, #/clave, #/
 */

let handler = null;

export function currentRoute() {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw.startsWith('/')) return { path: '/', params: new URLSearchParams() };
  const [path, query = ''] = raw.split('?');
  return { path: path || '/', params: new URLSearchParams(query) };
}

export function navigate(path, { replace = false } = {}) {
  const target = `#${path}`;
  if (replace) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${target}`);
    handler?.(currentRoute());
  } else if (window.location.hash === target) {
    handler?.(currentRoute());
  } else {
    window.location.hash = target;
  }
}

export function startRouter(onRoute) {
  handler = onRoute;
  window.addEventListener('hashchange', () => handler(currentRoute()));
  handler(currentRoute());
}

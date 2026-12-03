/**
 * Configuración pública de la aplicación.
 *
 * Todo lo que hay aquí es PÚBLICO por diseño (el repositorio y el sitio
 * son públicos). La clave "publishable" de Supabase está pensada para el
 * navegador: no otorga acceso por sí misma; la seguridad la imponen RLS y
 * las funciones de la base de datos.
 *
 * NUNCA añadir aquí: claves secret/service_role, correos, contraseñas,
 * UUID de usuarios ni fechas o presupuestos (viven en la base de datos).
 */
export const DEFAULT_EXCHANGE_SLUG = 'weihnachten-2026';
const EDITION_PATTERN = /^[a-z0-9-]{3,60}$/;

/**
 * Edición activa. Por defecto, la real. Con ?edicion=prueba-2026 se abre la
 * edición de prueba (para validar con cuentas de prueba). No otorga ningún
 * acceso: la base de datos comprueba la pertenencia a cada edición.
 */
function resolveExchangeSlug() {
  const requested = new URLSearchParams(window.location.search).get('edicion');
  return requested && EDITION_PATTERN.test(requested) ? requested : DEFAULT_EXCHANGE_SLUG;
}

export const config = Object.freeze({
  supabaseUrl: 'https://xfpydxgevlmiqpzljgiu.supabase.co',
  supabasePublishableKey: 'sb_publishable_bl9jsB5kQjo1-rjNA7dPsg_1DeQCX5D',

  /** Edición activa del intercambio (christmas_exchanges.slug). */
  exchangeSlug: resolveExchangeSlug(),

  /**
   * Clave propia para la sesión en localStorage. Evita compartir sesión
   * con otras aplicaciones del mismo proyecto Supabase publicadas también
   * bajo martinvivanco.github.io (mismo origen).
   */
  authStorageKey: 'el-arte-de-desear.auth.v1',

  /** Longitud mínima de contraseña exigida por la interfaz. */
  minPasswordLength: 10,
});

/**
 * URL a la que Supabase devuelve a la persona tras abrir un enlace de
 * invitación o recuperación. Se calcula a partir de la página actual (sin
 * hash ni query) para que funcione igual en GitHub Pages y en local.
 * Debe estar incluida en Authentication → URL Configuration → Redirect URLs.
 */
export function authRedirectUrl() {
  const url = new URL(window.location.href);
  url.hash = '';
  url.search = '';
  if (config.exchangeSlug !== DEFAULT_EXCHANGE_SLUG) url.searchParams.set('edicion', config.exchangeSlug);
  return url.href;
}

export const isTestEdition = config.exchangeSlug !== DEFAULT_EXCHANGE_SLUG;

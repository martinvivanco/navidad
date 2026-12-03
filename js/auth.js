/**
 * Autenticación: correo + contraseña, activación por invitación,
 * creación de contraseña inicial y recuperación de acceso.
 *
 * No existe registro público en la interfaz. La autorización para
 * participar NO se decide aquí: la decide la base de datos comprobando
 * que auth.uid() figure en christmas_participants.
 */
import { supabase } from './supabase-client.js';
import { authRedirectUrl, config } from './config.js';
import { AppError, toAppError } from './errors.js';

/**
 * Marca persistente: la persona entró desde una invitación o un enlace de
 * recuperación y todavía no ha elegido contraseña. Se guarda en
 * localStorage para que, si cierra la pestaña, al volver se le pida crearla.
 */
const PASSWORD_SETUP_KEY = 'el-arte-de-desear.password-setup';

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

export function pendingPasswordSetup() {
  const value = safeStorage()?.getItem(PASSWORD_SETUP_KEY);
  return value === 'invite' || value === 'recovery' || value === 'temporary' ? value : null;
}

/** La base de datos indica que la contraseña actual es temporal. */
export function requirePasswordChange() {
  setPendingPasswordSetup('temporary');
}

function setPendingPasswordSetup(type) {
  const storage = safeStorage();
  if (!storage) return;
  if (type) storage.setItem(PASSWORD_SETUP_KEY, type);
  else storage.removeItem(PASSWORD_SETUP_KEY);
}

/**
 * Lee el fragmento que Supabase añade al volver de un enlace de correo:
 *   #access_token=…&refresh_token=…&type=invite|recovery|signup|magiclink
 *   #error=access_denied&error_code=otp_expired&error_description=…
 * Las rutas de la app empiezan por "#/", así que no hay ambigüedad.
 */
export function readAuthCallback(hash = window.location.hash) {
  const raw = hash.replace(/^#/, '');
  if (!raw || raw.startsWith('/')) return null;
  const params = new URLSearchParams(raw);

  if (params.has('error') || params.has('error_code')) {
    return { kind: 'error', code: params.get('error_code') || params.get('error') || 'unknown' };
  }
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) {
    return { kind: 'session', type: params.get('type') || 'unknown', accessToken, refreshToken };
  }
  return null;
}

/**
 * Completa el retorno desde un enlace de correo. Antes de cualquier
 * operación asíncrona elimina los tokens de la barra de direcciones y del
 * historial, para que no queden visibles ni se compartan por accidente.
 */
export async function completeAuthCallback(callback) {
  window.history.replaceState(null, '', window.location.pathname + window.location.search);

  if (callback.kind === 'error') {
    return { ok: false, reason: callback.code === 'otp_expired' ? 'expired' : 'invalid' };
  }

  const { data, error } = await supabase.auth.setSession({
    access_token: callback.accessToken,
    refresh_token: callback.refreshToken,
  });
  if (error || !data.session) {
    const appError = toAppError(error);
    return { ok: false, reason: appError.network ? 'network' : 'invalid' };
  }

  if (callback.type === 'invite' || callback.type === 'recovery') {
    setPendingPasswordSetup(callback.type);
  }
  return { ok: true, type: callback.type };
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw toAppError(error);
  return data.session;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw toAppError(error, 'No pudimos abrir la puerta. Inténtalo nuevamente.');
  // Si entra con contraseña, ya la tiene: no hay configuración pendiente.
  setPendingPasswordSetup(null);
  return data.session;
}

/**
 * Envía un enlace para crear o restablecer la contraseña.
 * Sirve tanto para "olvidé mi contraseña" como para activar una cuenta
 * cuyo enlace de invitación caducó.
 *
 * Para no revelar qué correos existen, la interfaz muestra siempre el
 * mismo mensaje; solo se distinguen los errores de red y de límite.
 */
export async function requestAccessLink(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: authRedirectUrl(),
  });
  if (!error) return;
  const appError = toAppError(error);
  if (appError.network || appError.code === 'over_email_send_rate_limit' || appError.code === 'over_request_rate_limit') {
    throw appError;
  }
  // Cualquier otro error (correo inexistente, etc.) se silencia a propósito.
}

export function validateNewPassword(password, confirmation) {
  return {
    length: password.length >= config.minPasswordLength,
    match: password.length > 0 && password === confirmation,
  };
}

export async function updatePassword(password, confirmation) {
  const checks = validateNewPassword(password, confirmation);
  if (!checks.length) {
    throw new AppError('password_short', `La contraseña necesita al menos ${config.minPasswordLength} caracteres.`);
  }
  if (!checks.match) {
    throw new AppError('password_mismatch', 'Las contraseñas no coinciden.');
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw toAppError(error, 'No pudimos guardar la contraseña. Inténtalo nuevamente.');
  setPendingPasswordSetup(null);
}

/** Cierra la sesión solo en este dispositivo. */
export async function signOut() {
  setPendingPasswordSetup(null);
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  // Aunque el servidor no responda, la sesión local queda eliminada.
  if (error && !toAppError(error).network) console.warn('signOut', error);
}

export function onAuthChange(callback) {
  const { data } = supabase.auth.onAuthStateChange((event, session) => callback(event, session));
  return () => data.subscription.unsubscribe();
}

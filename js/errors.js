/**
 * Traducción de errores técnicos a mensajes comprensibles.
 * Los mensajes creativos nunca ocultan qué ha pasado realmente.
 */

export class AppError extends Error {
  constructor(code, message, { cause, network = false } = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.network = network;
    if (cause) this.cause = cause;
  }
}

export const NETWORK_MESSAGE =
  'Nuestros mensajeros han perdido momentáneamente la señal. Tus datos siguen en el formulario: inténtalo nuevamente.';

/** Errores de negocio devueltos por las RPC como 'christmas:<código>'. */
const BUSINESS_MESSAGES = {
  not_authenticated: 'Tu sesión terminó. Vuelve a entrar para continuar.',
  not_participant: 'Esta experiencia es privada y tu cuenta no forma parte de ella.',
  exchange_not_found: 'No encontramos este intercambio.',
  exchange_completed: 'Nuestra pequeña Navidad ya se celebró: esta parte de la historia quedó guardada como recuerdo.',
  invalid_data: 'Algunos datos no tienen el formato esperado. Revísalos e inténtalo otra vez.',
  invalid_url: 'El enlace debe empezar por https:// y no contener espacios.',
  invalid_price: 'El precio debe ser un número, con hasta dos decimales.',
  invalid_image_path: 'No pudimos asociar esa imagen. Vuelve a subirla.',
  config_not_confirmed: 'Primero ambos deben confirmar la fecha y el presupuesto.',
  config_version_mismatch: 'La propuesta cambió mientras la leías. Revisa la versión más reciente antes de confirmar.',
  config_fields_locked: 'Con una carta ya sellada, el presupuesto y la fecha límite de deseos no pueden cambiar.',
  config_unchanged: 'La propuesta es idéntica a la actual.',
  no_proposal: 'Todavía no hay ninguna propuesta que confirmar.',
  invalid_celebration_at: 'La fecha de la celebración debe estar en el futuro.',
  invalid_budget: 'El presupuesto debe ser un monto positivo en soles.',
  invalid_wishes_deadline: 'La fecha límite de deseos debe estar entre hoy y la celebración.',
  invalid_gifts_deadline: 'La fecha sugerida para los regalos debe estar entre hoy y la celebración.',
  invalid_description: 'La descripción es demasiado larga.',
  celebration_in_progress: 'La celebración ya empezó a confirmarse: esto ya no puede modificarse.',
  letter_sealed: 'Tu carta está sellada: sus deseos ya no pueden editarse.',
  letter_already_sealed: 'Tu carta ya estaba sellada.',
  letter_incomplete: 'Tu carta necesita tres deseos, cada uno con nombre y explicación.',
  letter_not_sealed: 'Tu carta no está sellada.',
  letters_revealed: 'Ambas cartas ya se abrieron: el sello no puede deshacerse.',
  letters_not_revealed: 'Las cartas todavía no se han abierto.',
  price_over_budget: 'Algún deseo supera el presupuesto acordado. Corrígelo antes de sellar.',
  wish_limit_reached: 'Tu carta ya tiene sus tres deseos.',
  wish_not_found: 'No encontramos ese deseo.',
  invalid_order: 'No pudimos guardar el nuevo orden. Recarga e inténtalo de nuevo.',
  cannot_choose_own_wish: 'Solo puedes elegir entre los deseos de tu pareja.',
  selection_already_confirmed: 'Tu elección ya está confirmada.',
  selection_not_confirmed: 'No hay una elección confirmada que reabrir.',
  selection_required: 'Las pistas se habilitan después de confirmar tu elección secreta.',
  selections_pending: 'Ambas elecciones deben estar confirmadas.',
  invalid_clue_kind: 'Ese tipo de pista no existe.',
  clue_not_found: 'Primero guarda la pista.',
  clue_incomplete: 'A la pista le faltan datos para publicarse.',
  clue_already_released: 'Esa pista ya fue revelada y no puede cambiar.',
  clue_not_scheduled: 'Esa pista no estaba programada.',
  clue_not_deletable: 'Una pista ya revelada no puede borrarse.',
  release_in_past: 'La fecha de revelación ya pasó.',
  release_too_far: 'La fecha de revelación está demasiado lejos.',
  invalid_prediction: 'Solo puedes elegir entre tus propios deseos.',
  celebration_not_open: 'La confirmación se habilita el día de nuestra celebración.',
  celebration_not_confirmed: 'No habías confirmado la celebración.',
  exchange_not_completed: 'El recuerdo se habilita cuando ambos confirmen la celebración.',
};

/** Códigos de Supabase Auth (error.code). */
const AUTH_MESSAGES = {
  invalid_credentials: 'El correo o la contraseña no coinciden.',
  email_not_confirmed: 'Tu cuenta aún no está activada. Usa el enlace de tu invitación o solicita uno nuevo.',
  user_banned: 'Esta cuenta no puede acceder en este momento.',
  over_request_rate_limit: 'Demasiados intentos seguidos. Espera unos minutos antes de volver a intentarlo.',
  over_email_send_rate_limit: 'Ya se enviaron varios correos hace poco. Espera un rato antes de pedir otro enlace.',
  same_password: 'La nueva contraseña debe ser distinta de la anterior.',
  weak_password: 'Esa contraseña es demasiado débil. Prueba con una frase más larga.',
  reauthentication_needed: 'Por seguridad, solicita un enlace de acceso nuevo para cambiar la contraseña.',
  session_not_found: 'Tu sesión terminó. Vuelve a entrar.',
  refresh_token_not_found: 'Tu sesión terminó. Vuelve a entrar.',
  otp_expired: 'El enlace caducó o ya fue utilizado.',
  validation_failed: 'Revisa los datos introducidos.',
  email_address_invalid: 'Ese correo no parece válido.',
};

export function isNetworkError(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!error) return false;
  if (error.network) return true;
  const name = error.name || '';
  const message = String(error.message || '');
  return (
    name === 'AuthRetryableFetchError' ||
    error.status === 0 ||
    (error instanceof TypeError && /fetch|network|load failed/i.test(message)) ||
    /Failed to fetch|NetworkError|Load failed|network request failed/i.test(message)
  );
}

/** Convierte cualquier error (Auth, PostgREST, red) en AppError. */
export function toAppError(error, fallback = 'Algo no salió como esperábamos. Inténtalo nuevamente.') {
  if (error instanceof AppError) return error;
  if (isNetworkError(error)) return new AppError('network', NETWORK_MESSAGE, { cause: error, network: true });

  const message = String(error?.message || '');
  const business = message.match(/christmas:([a-z_]+)/);
  if (business) {
    const code = business[1];
    return new AppError(code, BUSINESS_MESSAGES[code] || fallback, { cause: error });
  }

  const authCode = error?.code || (error?.status === 429 ? 'over_request_rate_limit' : null);
  if (authCode && AUTH_MESSAGES[authCode]) {
    return new AppError(authCode, AUTH_MESSAGES[authCode], { cause: error });
  }
  if (error?.code === '42501' || /permission denied/i.test(message)) {
    return new AppError('forbidden', BUSINESS_MESSAGES.not_participant, { cause: error });
  }
  if (/JWT expired|invalid JWT/i.test(message) || error?.code === 'PGRST301' || error?.code === 'PGRST303') {
    return new AppError('session_expired', BUSINESS_MESSAGES.not_authenticated, { cause: error });
  }
  return new AppError(authCode || 'unknown', fallback, { cause: error });
}

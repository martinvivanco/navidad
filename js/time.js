/**
 * Fechas en la zona horaria de la experiencia (America/Lima, UTC−05:00,
 * sin horario de verano). Los valores se envían al servidor con su
 * desfase explícito; las comprobaciones válidas son siempre las del
 * servidor.
 */
export const TIME_ZONE = 'America/Lima';
const LIMA_OFFSET = '-05:00';

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** { date: 'YYYY-MM-DD', time: 'HH:MM' } de un instante, en Lima. */
export function limaParts(value) {
  const parts = Object.fromEntries(partsFormatter.formatToParts(new Date(value)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Fecha de hoy en Lima ('YYYY-MM-DD'). */
export function todayLima() {
  return limaParts(Date.now()).date;
}

/** Instante ISO a partir de fecha y hora locales de Lima. */
export function limaIso(date, time) {
  return `${date}T${time}:00${LIMA_OFFSET}`;
}

export function formatDateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(new Date(value));
}

/** Fecha sin hora ('YYYY-MM-DD') en formato largo, sin desplazamientos por zona. */
export function formatDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long',
  }).format(new Date(`${value}T12:00:00Z`));
}

export function formatShortDateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: TIME_ZONE, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }).format(new Date(value));
}

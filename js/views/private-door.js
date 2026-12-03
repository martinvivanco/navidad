import { h } from '../ui.js';
import { gateLayout } from './gate.js';

/**
 * #/privado — se muestra cuando una cuenta válida de Supabase (por
 * ejemplo, de otra aplicación del mismo proyecto) intenta entrar sin estar
 * registrada en christmas_participants. La sesión ya se cerró al llegar.
 */
export function privateDoorView() {
  return gateLayout({
    single: true,
    cardTitle: 'Esta puerta pertenece a otra historia',
    cardLead: 'Tu cuenta no forma parte de esta experiencia privada, así que hemos cerrado la sesión. Si crees que es un error, avisa a quien te invitó.',
    content: h('a', { class: 'btn btn--primary btn--block', href: '#/entrar' }, 'Volver a la entrada'),
    footnote: 'Informe de Sapi: el expediente permanece bajo estricta confidencialidad.',
  });
}

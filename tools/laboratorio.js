/**
 * Laboratorio de validación de la Fase 1.
 *
 * Recorre el ciclo completo del intercambio sobre la edición 'prueba-2026'
 * usando la API real de Supabase con cuatro clientes independientes:
 * anónimo, participante A (rol martin), participante B (rol alison) e
 * intruso X. Cada comprobación se ejecuta con la sesión de quien la haría
 * en la vida real: aquí no hay atajos de administrador.
 */
import { createClient } from '../js/vendor/supabase-js-2.120.0.mjs';
import { config } from '../js/config.js';

const SLUG = 'prueba-2026';
const BUCKET = 'christmas-private';

const logEl = document.getElementById('lab-log');
const summaryEl = document.getElementById('lab-summary');
const form = document.getElementById('lab-form');
const runButton = document.getElementById('lab-run');

let counts = { pass: 0, fail: 0, warn: 0 };

class Abort extends Error {}

function record(result, label, detail) {
  if (result in counts) counts[result] += 1;
  const item = document.createElement('li');
  item.dataset.result = result;
  const text = document.createElement('span');
  text.textContent = label;
  if (detail) {
    const small = document.createElement('small');
    small.textContent = detail;
    text.append(small);
  }
  item.append(text);
  logEl.append(item);
  summaryEl.textContent = `En curso… ${counts.pass} correctas · ${counts.fail} fallidas · ${counts.warn} avisos`;
}
const section = (title) => record('section', title);
const check = (ok, label, detail) => record(ok ? 'pass' : 'fail', label, ok ? undefined : detail);
const warn = (label, detail) => record('warn', label, detail);

const errText = (error) => (error ? `${error.code ?? error.statusCode ?? ''} ${error.message ?? ''}`.trim() : 'no hubo error');
const isBusiness = (error, code) => Boolean(error?.message?.includes(`christmas:${code}`));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const limaDate = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(date);

function makeClient(name) {
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `lab-${name}` },
  });
}

function pngBlob() {
  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#D9BA7D';
  ctx.fillRect(0, 0, 24, 24);
  ctx.fillStyle = '#702C39';
  ctx.fillRect(6, 6, 12, 12);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function expectBusiness(promise, code, label) {
  const { error } = await promise;
  check(isBusiness(error, code), label, `se esperaba christmas:${code}; resultado: ${errText(error)}`);
}

async function expectApiDenied(promise, label) {
  const { error } = await promise;
  check(error?.code === '42501', label, `se esperaba 42501 (permiso denegado); resultado: ${errText(error)}`);
}

async function getState(client) {
  const { data, error } = await client.rpc('christmas_get_state', { p_slug: SLUG });
  if (error) throw new Abort(`christmas_get_state falló: ${errText(error)}`);
  return data;
}

async function rpcOk(client, fn, args, label) {
  const { data, error } = await client.rpc(fn, args);
  check(!error, label, errText(error));
  if (error) throw new Abort(`${label}: ${errText(error)}`);
  return data;
}

// Columnas legibles de las elecciones (reopen_reason es privado: migración 07).
const SELECTION_COLUMNS = 'chooser_participant_id,exchange_id,wish_id,status,confirmed_at,reopened_at,reopen_count';

async function countRows(client, table, filter = (q) => q, columns = '*') {
  const { data, error } = await filter(client.from(table).select(columns));
  if (error) return { count: null, error };
  return { count: data.length, rows: data, error: null };
}

async function canDownload(client, path) {
  const { data, error } = await client.storage.from(BUCKET).download(path);
  return Boolean(data) && !error;
}

async function upload(client, path, blob, options = {}) {
  return client.storage.from(BUCKET).upload(path, blob, { upsert: false, contentType: blob.type, ...options });
}

/** Se suscribe al pulso y devuelve una promesa que se resuelve con el primer evento. */
function listenPulse(client, exchangeId) {
  let resolveEvent;
  const event = new Promise((resolve) => { resolveEvent = resolve; });
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  const channel = client
    .channel(`lab-pulse-${exchangeId}`)
    .on('postgres_changes',
      { event: '*', schema: 'public', table: 'christmas_exchange_pulse', filter: `exchange_id=eq.${exchangeId}` },
      () => resolveEvent(true))
    .subscribe((status) => { if (status === 'SUBSCRIBED') resolveReady(true); });
  return { channel, event, ready };
}

const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => false)]);

async function run(values) {
  counts = { pass: 0, fail: 0, warn: 0 };
  logEl.replaceChildren();
  const anon = makeClient('anon');
  const A = makeClient('a');
  const B = makeClient('b');
  const X = makeClient('x');
  let pulse = null;

  try {
    // -----------------------------------------------------------------
    section('0 · Acceso anónimo (solo la clave pública)');
    {
      const { error } = await anon.rpc('christmas_get_state', { p_slug: SLUG });
      check(Boolean(error), 'Sin sesión no se puede invocar ninguna RPC', errText(error));
      const { data, error: e2 } = await anon.from('christmas_wishes').select('id');
      check(Boolean(e2) || (data ?? []).length === 0, 'Sin sesión no se lee ninguna tabla', errText(e2));
      const { data: files } = await anon.storage.from(BUCKET).list('');
      check(!files?.length, 'Sin sesión no se listan archivos privados');
    }

    // -----------------------------------------------------------------
    section('1 · Inicio de sesión');
    {
      const { error } = await anon.auth.signInWithPassword({ email: values.a_email, password: `${values.a_password}·incorrecta` });
      check(error?.code === 'invalid_credentials', 'Una contraseña incorrecta se rechaza', errText(error));
    }
    for (const [client, prefix, name] of [[A, 'a', 'Participante A'], [B, 'b', 'Participante B'], [X, 'x', 'Intruso X']]) {
      const { error } = await client.auth.signInWithPassword({ email: values[`${prefix}_email`], password: values[`${prefix}_password`] });
      check(!error, `${name}: inicio de sesión correcto`, errText(error));
      if (error) throw new Abort(`No se pudo iniciar sesión como ${name}. Revisa la cuenta en Authentication → Users.`);
    }

    let sA = await getState(A);
    const sB = await getState(B);
    const sX = await getState(X);
    if (!sA.authorized || !sB.authorized) {
      throw new Abort('Las cuentas A o B no son participantes de prueba-2026. Ejecuta database/admin/test_exchange_create.sql.');
    }
    check(sA.me.role === 'martin', 'A está registrado con el rol martin', JSON.stringify(sA.me));
    check(sB.me.role === 'alison', 'B está registrado con el rol alison', JSON.stringify(sB.me));
    check(sX.authorized === false, 'El intruso recibe authorized=false', JSON.stringify(sX));
    if (sA.stage !== 'configuration' || sA.config.version !== 0) {
      throw new Abort('La edición de prueba ya tiene datos. Ejecuta database/admin/test_exchange_reset.sql y vuelve a intentarlo.');
    }
    const ex = sA.exchange.id;
    const aPid = sA.me.participant_id;
    const bPid = sB.me.participant_id;

    // -----------------------------------------------------------------
    section('2 · Permisos de la API');
    {
      const r = await countRows(X, 'christmas_exchanges');
      check(r.count === 0, 'El intruso no ve ningún intercambio', errText(r.error));
      await expectBusiness(
        X.rpc('christmas_propose_configuration', { p_exchange_id: ex, p_celebration_at: new Date(Date.now() + 864e5).toISOString(), p_budget_max: 100 }),
        'not_participant', 'El intruso no puede ejecutar acciones del intercambio');
      await expectApiDenied(
        A.from('christmas_wishes').insert({ exchange_id: ex, owner_participant_id: aPid, position: 1, title: 'x' }),
        'Escritura directa en deseos denegada');
      await expectApiDenied(
        A.from('christmas_exchanges').update({ completed_at: new Date().toISOString() }).eq('id', ex),
        'Modificación directa de un estado crítico denegada');
      await expectApiDenied(
        A.from('christmas_selections').delete().eq('exchange_id', ex),
        'Borrado directo denegado');
      await expectApiDenied(
        A.from('christmas_participants').select('user_id'),
        'La columna user_id no es legible');
      // Columnas explícitas: user_id no es legible y select('*') la incluiría.
      const p = await countRows(A, 'christmas_participants', (q) => q.eq('exchange_id', ex), 'id, role_key, display_name');
      check(p.count === 2, 'A ve los dos perfiles de su edición', errText(p.error));
      const { error } = await A.schema('christmas_private').rpc('is_uuid', { p_value: 'x' });
      check(Boolean(error), 'El esquema interno christmas_private no está expuesto', errText(error));
    }

    // -----------------------------------------------------------------
    section('3 · Configuración con acuerdo mutuo');
    const serverNow = Date.parse(sA.server_now);
    const celebrationAt = new Date(serverNow + 10 * 60 * 1000);
    const celebrationToday = limaDate(new Date(serverNow)) === limaDate(celebrationAt);
    await expectBusiness(B.rpc('christmas_seal_letter', { p_exchange_id: ex }),
      'config_not_confirmed', 'No se puede sellar sin configuración acordada');
    const proposal = await rpcOk(A, 'christmas_propose_configuration', {
      p_exchange_id: ex, p_celebration_at: celebrationAt.toISOString(), p_budget_max: 300,
      p_wishes_deadline: null, p_gifts_deadline: null, p_description: 'Laboratorio de validación',
    }, 'A propone fecha y presupuesto');
    await expectBusiness(B.rpc('christmas_confirm_configuration', { p_exchange_id: ex, p_config_version: 999 }),
      'config_version_mismatch', 'Confirmar una versión obsoleta se rechaza');
    const confirmed = await rpcOk(B, 'christmas_confirm_configuration',
      { p_exchange_id: ex, p_config_version: proposal.config_version }, 'B confirma la propuesta');
    check(confirmed.confirmed_by_both === true, 'La configuración queda confirmada por ambos');
    sA = await getState(A);
    check(sA.stage === 'wishes', 'La etapa avanza a la carta de deseos', sA.stage);

    // -----------------------------------------------------------------
    section('4 · Storage privado antes del sellado');
    const png = await pngBlob();
    const aWishImage = `${ex}/${aPid}/wishes/${crypto.randomUUID()}.png`;
    {
      const { error } = await upload(A, aWishImage, png);
      check(!error, 'A sube una imagen a su carpeta', errText(error));
      const { error: e2 } = await upload(A, `${ex}/${bPid}/wishes/${crypto.randomUUID()}.png`, png);
      check(Boolean(e2), 'A NO puede subir a la carpeta de B', errText(e2));
      const { error: e3 } = await upload(X, `${ex}/${aPid}/wishes/${crypto.randomUUID()}.png`, png);
      check(Boolean(e3), 'El intruso NO puede subir archivos', errText(e3));
      const { error: e4 } = await upload(A, aWishImage, png, { upsert: true });
      check(Boolean(e4), 'Un archivo existente no se puede sobrescribir', errText(e4));
      const text = new Blob(['no soy una imagen'], { type: 'text/plain' });
      const { error: e5 } = await upload(A, `${ex}/${aPid}/wishes/${crypto.randomUUID()}.png`, text);
      check(Boolean(e5), 'Solo se aceptan imágenes (WebP, JPEG, PNG)', errText(e5));
      check(await canDownload(A, aWishImage), 'A puede ver su propia imagen');
      check(!(await canDownload(B, aWishImage)), 'B NO puede ver la imagen de A antes del doble sellado');
      check(!(await canDownload(X, aWishImage)), 'El intruso NO puede ver la imagen');
    }

    // -----------------------------------------------------------------
    section('5 · Cartas de deseos y sellado');
    await expectBusiness(A.rpc('christmas_save_wish', { p_exchange_id: ex, p_wish_id: null,
      p_data: { title: 'Prueba', reason: 'x', reference_url: 'javascript:alert(1)' } }),
      'invalid_url', 'Los enlaces javascript: se rechazan');
    await expectBusiness(A.rpc('christmas_save_wish', { p_exchange_id: ex, p_wish_id: null,
      p_data: { title: 'Prueba', reason: 'x', approx_price: 'mucho' } }),
      'invalid_price', 'Un precio no numérico se rechaza');
    const aWish1 = await rpcOk(A, 'christmas_save_wish', { p_exchange_id: ex, p_wish_id: null,
      p_data: { title: 'Libro (A)', reason: 'Para tardes tranquilas', reference_url: 'https://example.com/libro', approx_price: '120.50' } },
      'A guarda su primer deseo');
    await rpcOk(A, 'christmas_save_wish', { p_exchange_id: ex, p_wish_id: null,
      p_data: { title: 'Disco (A)', reason: 'Para escucharlo juntos', image_path: aWishImage } }, 'A guarda un deseo con imagen');
    await rpcOk(A, 'christmas_save_wish', { p_exchange_id: ex, p_wish_id: null,
      p_data: { title: 'Paseo (A)', reason: 'Una experiencia compartida' } }, 'A guarda su tercer deseo');

    pulse = listenPulse(B, ex);
    const subscribed = await within(pulse.ready, 8000);
    if (!subscribed) warn('Realtime: no se pudo suscribir al pulso en 8 s', 'La app sigue funcionando: recarga el estado al volver a la pestaña.');

    const sealA = await rpcOk(A, 'christmas_seal_letter', { p_exchange_id: ex }, 'A sella su carta');
    check(sealA.revealed === false, 'Con una sola carta sellada no hay revelación');
    if (subscribed) {
      const got = await within(pulse.event, 8000);
      if (got) check(true, 'Realtime: B recibe el aviso del sellado (sin contenido)');
      else warn('Realtime: B no recibió el aviso en 8 s', 'Revisa que christmas_exchange_pulse esté en la publicación supabase_realtime.');
    }
    await expectBusiness(A.rpc('christmas_save_wish', { p_exchange_id: ex, p_wish_id: aWish1.id, p_data: { title: 'Cambio', reason: 'x' } }),
      'letter_sealed', 'Un deseo sellado no se puede editar');
    await A.storage.from(BUCKET).remove([aWishImage]);
    check(await canDownload(A, aWishImage), 'La imagen de una carta sellada no se puede borrar');
    {
      const r = await countRows(B, 'christmas_wishes', (q) => q.eq('owner_participant_id', aPid));
      check(r.count === 0, 'B NO ve los deseos de A antes de sellar su propia carta', errText(r.error));
      sA = await getState(A);
      const sBnow = await getState(B);
      check(Boolean(sBnow.progress.martin.letter_sealed_at) && sBnow.progress.martin.wishes_saved == null,
        'B sabe que la carta de A está sellada, sin datos de su contenido');
    }
    const bWishIds = [];
    for (const [title, reason] of [['Bufanda (B)', 'Para el invierno'], ['Cuaderno (B)', 'Para dibujar'], ['Concierto (B)', 'Para recordar']]) {
      const w = await rpcOk(B, 'christmas_save_wish', { p_exchange_id: ex, p_wish_id: null, p_data: { title, reason } }, `B guarda «${title}»`);
      bWishIds.push(w.id);
    }
    const sealB = await rpcOk(B, 'christmas_seal_letter', { p_exchange_id: ex }, 'B sella su carta');
    check(sealB.revealed === true, 'El segundo sellado activa la revelación');
    {
      const r = await countRows(B, 'christmas_wishes', (q) => q.eq('exchange_id', ex));
      check(r.count === 6, 'Tras el doble sellado B ve los seis deseos', `${r.count} filas`);
      check(await canDownload(B, aWishImage), 'Tras la revelación B puede ver la imagen del deseo de A');
      const rx = await countRows(X, 'christmas_wishes');
      check(rx.count === 0, 'El intruso sigue sin ver deseos', errText(rx.error));
      check(!(await canDownload(X, aWishImage)), 'El intruso sigue sin ver imágenes');
    }
    await expectBusiness(A.rpc('christmas_unseal_letter', { p_exchange_id: ex }),
      'letters_revealed', 'Tras la revelación no se puede deshacer el sellado');

    // -----------------------------------------------------------------
    section('6 · Elección secreta');
    const aWishes = (await countRows(B, 'christmas_wishes', (q) => q.eq('owner_participant_id', aPid).order('position'))).rows ?? [];
    await expectBusiness(B.rpc('christmas_confirm_selection', { p_exchange_id: ex, p_wish_id: bWishIds[0] }),
      'cannot_choose_own_wish', 'Nadie puede elegir un deseo propio');
    await rpcOk(B, 'christmas_confirm_selection', { p_exchange_id: ex, p_wish_id: aWishes[0].id }, 'B confirma su elección');
    {
      const r = await countRows(A, 'christmas_selections', (q) => q.eq('exchange_id', ex), SELECTION_COLUMNS);
      check(r.count === 0, 'A NO puede consultar la elección de B', `${r.count} filas visibles`);
      sA = await getState(A);
      check(sA.progress.alison.selection_status === 'confirmed', 'A solo sabe que B ya eligió');
      check(!JSON.stringify(sA).includes(aWishes[0].id), 'El estado compartido no contiene el deseo elegido');
    }
    await rpcOk(B, 'christmas_reopen_selection', { p_exchange_id: ex, p_reason: 'Agotado' }, 'B reabre su elección por disponibilidad');
    sA = await getState(A);
    check(sA.progress.alison.selection_status === 'reopened', 'A ve «elección en revisión», sin detalles');
    await rpcOk(B, 'christmas_confirm_selection', { p_exchange_id: ex, p_wish_id: aWishes[1].id }, 'B confirma una nueva elección');
    await rpcOk(A, 'christmas_confirm_selection', { p_exchange_id: ex, p_wish_id: bWishIds[0] }, 'A confirma su elección');

    // -----------------------------------------------------------------
    section('7 · Pistas y desbloqueo programado (hora del servidor)');
    sA = await getState(A);
    const releaseAt = new Date(Date.parse(sA.server_now) + 10_000);
    await rpcOk(A, 'christmas_save_clue', { p_exchange_id: ex, p_kind: 'riddle', p_data: { riddle_text: 'Tiene agujas pero no cose' } }, 'A guarda un acertijo');
    await rpcOk(A, 'christmas_publish_clue', { p_exchange_id: ex, p_kind: 'riddle', p_release_at: releaseAt.toISOString() }, 'A programa el acertijo para dentro de 10 s');
    const clueImage = `${ex}/${aPid}/clues/${crypto.randomUUID()}.png`;
    {
      const { error } = await upload(A, clueImage, png);
      check(!error, 'A sube la imagen de una pista visual', errText(error));
      await rpcOk(A, 'christmas_save_clue', { p_exchange_id: ex, p_kind: 'image', p_data: { image_path: clueImage } }, 'A guarda la pista visual como borrador');
      const r = await countRows(B, 'christmas_clues', (q) => q.eq('author_participant_id', aPid));
      check(r.count === 0, 'B NO ve pistas programadas ni borradores', `${r.count} filas`);
      check(!(await canDownload(B, clueImage)), 'B NO puede ver la imagen de una pista no publicada');
      const sBnow = await getState(B);
      check(sBnow.progress.martin.clues_released === 0 && sBnow.progress.martin.clues_scheduled == null,
        'El estado no revela que hay pistas programadas');
    }
    summaryEl.textContent = 'Esperando el desbloqueo programado (12 s)…';
    await sleep(12_000);
    {
      const r = await countRows(B, 'christmas_clues', (q) => q.eq('author_participant_id', aPid));
      check(r.count === 1 && r.rows?.[0]?.kind === 'riddle', 'Al llegar la hora, B ve el acertijo (y solo ese)', `${r.count} filas`);
      check(!(await canDownload(B, clueImage)), 'La imagen en borrador sigue oculta');
    }
    await expectBusiness(A.rpc('christmas_save_clue', { p_exchange_id: ex, p_kind: 'riddle', p_data: { riddle_text: 'otro' } }),
      'clue_already_released', 'Una pista revelada ya no se puede editar');

    // -----------------------------------------------------------------
    section('8 · Predicción y detalle (privados)');
    await rpcOk(B, 'christmas_save_prediction', { p_exchange_id: ex, p_wish_id: bWishIds[1], p_note: 'Intuición' }, 'B guarda su predicción');
    await rpcOk(B, 'christmas_set_secret_detail', { p_exchange_id: ex, p_prepared: true, p_note: 'Carta escrita a mano' }, 'B marca su detalle como preparado');
    {
      const r1 = await countRows(A, 'christmas_predictions', (q) => q.eq('exchange_id', ex));
      check(r1.count === 0, 'A NO ve la predicción de B');
      const r2 = await countRows(A, 'christmas_secret_details', (q) => q.eq('exchange_id', ex));
      check(r2.count === 0, 'A NO ve el detalle secreto de B');
    }

    // -----------------------------------------------------------------
    section('9 · Celebración bilateral y recuerdo');
    if (!celebrationToday) {
      warn('Celebración omitida: la fecha de prueba cae en otro día en Lima', 'Repite el laboratorio en otro momento para cubrir esta parte; las pruebas SQL ya la validan.');
    } else {
      sA = await getState(A);
      check(sA.stage === 'celebration', 'Con ambas elecciones y el día abierto, la etapa es la celebración', sA.stage);
      const first = await rpcOk(A, 'christmas_confirm_celebration', { p_exchange_id: ex }, 'A confirma la celebración');
      check(first.completed === false, 'Una sola confirmación no completa el intercambio');
      const r0 = await countRows(A, 'christmas_selections', (q) => q.eq('exchange_id', ex), SELECTION_COLUMNS);
      check(r0.count === 1, 'Hasta la doble confirmación A solo ve su propia elección', `${r0.count} filas`);
      const second = await rpcOk(B, 'christmas_confirm_celebration', { p_exchange_id: ex }, 'B confirma la celebración');
      check(second.completed === true, 'La segunda confirmación completa el intercambio');
      const r1 = await countRows(A, 'christmas_selections', (q) => q.eq('exchange_id', ex), SELECTION_COLUMNS);
      check(r1.count === 2, 'Se revelan ambas elecciones', `${r1.count} filas`);
      const reason = await A.from('christmas_selections').select('reopen_reason').eq('exchange_id', ex);
      check(Boolean(reason.error), 'El motivo de una reapertura sigue siendo privado (migración 07)', reason.error?.message ?? 'legible');
      const r2 = await countRows(A, 'christmas_predictions', (q) => q.eq('exchange_id', ex));
      check(r2.count === 1, 'Se revelan las predicciones');
      const r3 = await countRows(A, 'christmas_secret_details', (q) => q.eq('exchange_id', ex));
      check(r3.count === 0, 'El detalle secreto sigue siendo solo de su autor');
      await expectBusiness(A.rpc('christmas_save_wish', { p_exchange_id: ex, p_wish_id: null, p_data: { title: 'x' } }),
        'exchange_completed', 'Las operaciones ordinarias quedan bloqueadas');
      const memory = `${ex}/${aPid}/memories/${crypto.randomUUID()}.png`;
      const { error } = await upload(A, memory, png);
      check(!error, 'A sube una foto del recuerdo', errText(error));
      await rpcOk(A, 'christmas_save_memory', { p_exchange_id: ex, p_reflection: 'Una noche preciosa', p_photo_path: memory }, 'A guarda su reflexión');
      check(await canDownload(B, memory), 'B puede ver la foto del recuerdo');
      check(!(await canDownload(X, memory)), 'El intruso no puede verla');
    }
  } catch (error) {
    if (error instanceof Abort) record('fail', 'Validación detenida', error.message);
    else record('fail', 'Error inesperado del laboratorio', String(error?.stack || error));
  } finally {
    if (pulse) B.removeChannel(pulse.channel);
    await Promise.allSettled([A, B, X].map((c) => c.auth.signOut({ scope: 'local' })));
  }

  const ok = counts.fail === 0;
  summaryEl.dataset.state = ok ? 'ok' : 'fail';
  summaryEl.textContent = `${ok ? 'Validación superada' : 'Hay fallos'}: ${counts.pass} correctas · ${counts.fail} fallidas · ${counts.warn} avisos. `
    + 'Para repetirla, ejecuta database/admin/test_exchange_reset.sql.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form).entries());
  if (Object.values(values).some((v) => !String(v).trim())) {
    summaryEl.textContent = 'Completa los seis campos.';
    return;
  }
  runButton.disabled = true;
  runButton.textContent = 'Validando…';
  try {
    await run(values);
  } finally {
    runButton.disabled = false;
    runButton.textContent = 'Ejecutar validación';
  }
});

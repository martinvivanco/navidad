-- =====================================================================
-- 03 · FUNCIONES RPC (reglas de negocio)
-- ---------------------------------------------------------------------
-- Única vía de escritura para el cliente. Cada función:
--   1. Obtiene la identidad con auth.uid() (nunca acepta user_id).
--   2. Verifica la pertenencia al intercambio.
--   3. Bloquea la fila del intercambio (serializa acciones simultáneas).
--   4. Valida la etapa y los datos.
--   5. Escribe y, si el cambio es compartible, incrementa el pulso.
-- Los errores usan el formato 'christmas:<código>' (ver js/errors.js).
-- =====================================================================

-- ---------------------------------------------------------------------
-- ESTADO COMPARTIDO
-- Devuelve solo información que puede compartirse. Para el participante
-- conectado incluye además su propio progreso privado.
-- Nunca incluye identificadores de deseos elegidos.
-- ---------------------------------------------------------------------
create function public.christmas_get_state(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ex       public.christmas_exchanges;
  v_me       public.christmas_participants;
  v_partner  public.christmas_participants;
  v_p        public.christmas_participants;
  v_progress jsonb := '{}'::jsonb;
  v_is_me    boolean;
  v_sealed_count int;
  v_selected_count int;
  v_stage    text;
begin
  if (select auth.uid()) is null then
    return jsonb_build_object('authorized', false, 'reason', 'not_authenticated');
  end if;

  select e.* into v_ex from public.christmas_exchanges e where e.slug = p_slug;
  if not found then
    return jsonb_build_object('authorized', false, 'reason', 'not_participant');
  end if;

  select p.* into v_me from public.christmas_participants p
  where p.exchange_id = v_ex.id and p.user_id = (select auth.uid());
  if not found then
    -- Misma respuesta que un intercambio inexistente: no confirma nada.
    return jsonb_build_object('authorized', false, 'reason', 'not_participant');
  end if;

  v_partner := christmas_private.partner_of(v_me);

  for v_p in
    select p.* from public.christmas_participants p where p.exchange_id = v_ex.id order by p.role_key
  loop
    v_is_me := v_p.id = v_me.id;
    v_progress := v_progress || jsonb_build_object(v_p.role_key, jsonb_build_object(
      'participant_id', v_p.id,
      'display_name', v_p.display_name,
      'is_me', v_is_me,
      'config_confirmed', exists (
        select 1 from public.christmas_configuration_confirmations c
        where c.participant_id = v_p.id and c.config_version = v_ex.config_version and v_ex.config_version > 0),
      'letter_sealed_at', (select l.sealed_at from public.christmas_letters l where l.participant_id = v_p.id),
      'selection_status', coalesce(
        (select s.status from public.christmas_selections s where s.chooser_participant_id = v_p.id), 'pending'),
      'clues_released', (
        select count(*) from public.christmas_clues c
        where c.author_participant_id = v_p.id and c.release_at is not null and c.release_at <= now()),
      'celebration_confirmed_at', (
        select cc.confirmed_at from public.christmas_completion_confirmations cc where cc.participant_id = v_p.id),
      -- Datos privados: solo para el propio participante.
      'wishes_saved', case when v_is_me then (
        select count(*) from public.christmas_wishes w where w.owner_participant_id = v_p.id) end,
      'wishes_complete', case when v_is_me then (
        select count(*) from public.christmas_wishes w
        where w.owner_participant_id = v_p.id and w.title is not null and w.reason is not null) end,
      'clues_scheduled', case when v_is_me then (
        select count(*) from public.christmas_clues c
        where c.author_participant_id = v_p.id and c.release_at > now()) end,
      'clues_draft', case when v_is_me then (
        select count(*) from public.christmas_clues c
        where c.author_participant_id = v_p.id and c.release_at is null) end,
      'detail_prepared', case when v_is_me then exists (
        select 1 from public.christmas_secret_details d
        where d.participant_id = v_p.id and d.prepared_at is not null) end,
      'prediction_saved', case when v_is_me then exists (
        select 1 from public.christmas_predictions pr where pr.participant_id = v_p.id) end
    ));
  end loop;

  select count(*) into v_sealed_count
  from public.christmas_letters l where l.exchange_id = v_ex.id and l.sealed_at is not null;
  select count(*) into v_selected_count
  from public.christmas_selections s where s.exchange_id = v_ex.id and s.status = 'confirmed';

  v_stage := case
    when v_ex.completed_at is not null then 'memories'
    when v_ex.letters_revealed_at is null and v_ex.config_confirmed_at is null and v_sealed_count = 0
      then 'configuration'
    when v_ex.letters_revealed_at is null then 'wishes'
    when v_selected_count < 2 then 'selection'
    when christmas_private.celebration_open(v_ex) then 'celebration'
    else 'preparation'
  end;

  return jsonb_build_object(
    'authorized', true,
    'server_now', now(),
    'stage', v_stage,
    'exchange', jsonb_build_object(
      'id', v_ex.id,
      'slug', v_ex.slug,
      'title', v_ex.title,
      'edition_label', v_ex.edition_label,
      'timezone', v_ex.timezone,
      'currency', v_ex.currency,
      'letters_revealed_at', v_ex.letters_revealed_at,
      'completed_at', v_ex.completed_at,
      'celebration_open', christmas_private.celebration_open(v_ex)
    ),
    'config', jsonb_build_object(
      'version', v_ex.config_version,
      'celebration_at', v_ex.celebration_at,
      'budget_max', v_ex.budget_max,
      'wishes_deadline', v_ex.wishes_deadline,
      'gifts_deadline', v_ex.gifts_deadline,
      'description', v_ex.description,
      'proposed_by_role', (select p.role_key from public.christmas_participants p where p.id = v_ex.proposed_by),
      'proposed_at', v_ex.proposed_at,
      'confirmed_at', v_ex.config_confirmed_at,
      'budget_locked', v_sealed_count > 0,
      'editable', v_ex.completed_at is null and not exists (
        select 1 from public.christmas_completion_confirmations cc where cc.exchange_id = v_ex.id)
    ),
    'me', jsonb_build_object(
      'participant_id', v_me.id,
      'role', v_me.role_key,
      'display_name', v_me.display_name,
      'greeting', v_me.greeting,
      'intro_seen', v_me.intro_seen_at is not null,
      'password_change_required', v_me.password_change_required
    ),
    'partner', case when v_partner.id is null then null else jsonb_build_object(
      'participant_id', v_partner.id,
      'role', v_partner.role_key,
      'display_name', v_partner.display_name
    ) end,
    'progress', v_progress
  );
end $$;

-- ---------------------------------------------------------------------
-- INTRODUCCIÓN
-- ---------------------------------------------------------------------
create function public.christmas_mark_intro_seen(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
begin
  update public.christmas_participants
     set intro_seen_at = coalesce(intro_seen_at, now())
   where id = v_me.id;
end $$;

-- ---------------------------------------------------------------------
-- CONTRASEÑA TEMPORAL
-- La app llama a esta función justo después de que la persona cambie su
-- contraseña temporal (supabase.auth.updateUser). Solo afecta a su propia
-- fila y solo puede desactivar la marca, nunca activarla.
-- ---------------------------------------------------------------------
create function public.christmas_acknowledge_password_change(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
begin
  update public.christmas_participants
     set password_change_required = false
   where user_id = v_me.user_id and password_change_required;
end $$;

-- ---------------------------------------------------------------------
-- ETAPA I · CONFIGURACIÓN
-- ---------------------------------------------------------------------
create function public.christmas_propose_configuration(
  p_exchange_id     uuid,
  p_celebration_at  timestamptz,
  p_budget_max      numeric,
  p_wishes_deadline date default null,
  p_gifts_deadline  date default null,
  p_description     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex    public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_desc  text := christmas_private.clean_text(p_description);
  v_today date := christmas_private.local_today(v_ex);
  v_celebration_day date;
  v_any_sealed boolean;
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_completion_confirmations c where c.exchange_id = v_ex.id) then
    perform christmas_private.fail('celebration_in_progress');
  end if;

  if p_celebration_at is null or p_celebration_at <= now() then
    perform christmas_private.fail('invalid_celebration_at');
  end if;
  if p_budget_max is null or p_budget_max <= 0 or p_budget_max > 100000
     or p_budget_max <> round(p_budget_max, 2) then
    perform christmas_private.fail('invalid_budget');
  end if;
  v_celebration_day := (p_celebration_at at time zone v_ex.timezone)::date;
  if p_wishes_deadline is not null and (p_wishes_deadline < v_today or p_wishes_deadline > v_celebration_day) then
    perform christmas_private.fail('invalid_wishes_deadline');
  end if;
  if p_gifts_deadline is not null and (p_gifts_deadline < v_today or p_gifts_deadline > v_celebration_day) then
    perform christmas_private.fail('invalid_gifts_deadline');
  end if;
  if v_desc is not null and char_length(v_desc) > 1000 then
    perform christmas_private.fail('invalid_description');
  end if;

  -- Una vez sellada alguna carta, el presupuesto y la fecha límite de
  -- deseos quedan fijos: cambiarlos alteraría un intercambio ya iniciado.
  select exists (
    select 1 from public.christmas_letters l where l.exchange_id = v_ex.id and l.sealed_at is not null
  ) into v_any_sealed;
  if v_any_sealed and (
       p_budget_max is distinct from v_ex.budget_max
    or p_wishes_deadline is distinct from v_ex.wishes_deadline) then
    perform christmas_private.fail('config_fields_locked');
  end if;

  if v_ex.config_version > 0
     and p_celebration_at = v_ex.celebration_at
     and p_budget_max = v_ex.budget_max
     and p_wishes_deadline is not distinct from v_ex.wishes_deadline
     and p_gifts_deadline is not distinct from v_ex.gifts_deadline
     and v_desc is not distinct from v_ex.description then
    perform christmas_private.fail('config_unchanged');
  end if;

  update public.christmas_exchanges
     set config_version = config_version + 1,
         celebration_at = p_celebration_at,
         budget_max = p_budget_max,
         wishes_deadline = p_wishes_deadline,
         gifts_deadline = p_gifts_deadline,
         description = v_desc,
         proposed_by = v_me.id,
         proposed_at = now(),
         config_confirmed_at = null
   where id = v_ex.id
   returning * into v_ex;

  -- Quien propone acepta implícitamente su propia propuesta. Las
  -- confirmaciones de versiones anteriores dejan de ser válidas.
  insert into public.christmas_configuration_confirmations as c
    (exchange_id, participant_id, config_version, confirmed_at)
  values (v_ex.id, v_me.id, v_ex.config_version, now())
  on conflict (participant_id) do update
    set config_version = excluded.config_version, confirmed_at = excluded.confirmed_at;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('config_version', v_ex.config_version);
end $$;

create function public.christmas_confirm_configuration(p_exchange_id uuid, p_config_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_confirmations int;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.config_version = 0 then
    perform christmas_private.fail('no_proposal');
  end if;
  -- Evita confirmar una versión que la pareja acaba de modificar.
  if p_config_version is distinct from v_ex.config_version then
    perform christmas_private.fail('config_version_mismatch');
  end if;

  insert into public.christmas_configuration_confirmations as c
    (exchange_id, participant_id, config_version, confirmed_at)
  values (v_ex.id, v_me.id, v_ex.config_version, now())
  on conflict (participant_id) do update
    set config_version = excluded.config_version, confirmed_at = excluded.confirmed_at;

  select count(*) into v_confirmations
  from public.christmas_configuration_confirmations c
  where c.exchange_id = v_ex.id and c.config_version = v_ex.config_version;

  if v_confirmations = 2 and v_ex.config_confirmed_at is null then
    update public.christmas_exchanges set config_confirmed_at = now() where id = v_ex.id;
  end if;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('confirmed_by_both', v_confirmations = 2);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA II · DESEOS
-- p_data: { title, reason, reference_url, approx_price, color,
--           size_label, model, notes, image_path }
-- ---------------------------------------------------------------------
create function public.christmas_save_wish(p_exchange_id uuid, p_wish_id uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_wishes;
  v_position smallint;
  v_title text := christmas_private.clean_text(p_data ->> 'title');
  v_reason text := christmas_private.clean_text(p_data ->> 'reason');
  v_url text := christmas_private.clean_url(p_data ->> 'reference_url');
  v_price numeric := christmas_private.clean_price(p_data ->> 'approx_price');
  v_image text := christmas_private.clean_own_path(p_data ->> 'image_path', v_me, 'wishes');
begin
  perform christmas_private.assert_open(v_ex);
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    perform christmas_private.fail('invalid_data');
  end if;
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_sealed');
  end if;

  if p_wish_id is null then
    select min(g)::smallint into v_position
    from generate_series(1, 3) g
    where not exists (
      select 1 from public.christmas_wishes w where w.owner_participant_id = v_me.id and w.position = g);
    if v_position is null then
      perform christmas_private.fail('wish_limit_reached');
    end if;

    insert into public.christmas_wishes (
      exchange_id, owner_participant_id, position, title, reason, reference_url,
      approx_price, color, size_label, model, notes, image_path)
    values (
      v_ex.id, v_me.id, v_position, v_title, v_reason, v_url, v_price,
      christmas_private.clean_text(p_data ->> 'color'),
      christmas_private.clean_text(p_data ->> 'size_label'),
      christmas_private.clean_text(p_data ->> 'model'),
      christmas_private.clean_text(p_data ->> 'notes'),
      v_image)
    returning * into v_row;
  else
    update public.christmas_wishes w
       set title = v_title,
           reason = v_reason,
           reference_url = v_url,
           approx_price = v_price,
           color = christmas_private.clean_text(p_data ->> 'color'),
           size_label = christmas_private.clean_text(p_data ->> 'size_label'),
           model = christmas_private.clean_text(p_data ->> 'model'),
           notes = christmas_private.clean_text(p_data ->> 'notes'),
           image_path = v_image
     where w.id = p_wish_id and w.owner_participant_id = v_me.id
    returning * into v_row;
    if not found then
      perform christmas_private.fail('wish_not_found');
    end if;
  end if;

  return to_jsonb(v_row);
end $$;

create function public.christmas_delete_wish(p_exchange_id uuid, p_wish_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_wishes;
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_sealed');
  end if;
  delete from public.christmas_wishes w
   where w.id = p_wish_id and w.owner_participant_id = v_me.id
  returning * into v_row;
  if not found then
    perform christmas_private.fail('wish_not_found');
  end if;
  -- El cliente usa image_path para borrar la imagen huérfana de Storage.
  return jsonb_build_object('image_path', v_row.image_path);
end $$;

-- Reordenamiento visual (sin prioridad). p_wish_ids debe contener
-- exactamente los deseos propios, en el nuevo orden.
create function public.christmas_reorder_wishes(p_exchange_id uuid, p_wish_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_own uuid[];
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_sealed');
  end if;
  select coalesce(array_agg(w.id order by w.id), '{}') into v_own
  from public.christmas_wishes w where w.owner_participant_id = v_me.id;

  if p_wish_ids is null
     or cardinality(p_wish_ids) <> cardinality(v_own)
     or (select array_agg(x order by x) from unnest(p_wish_ids) x) is distinct from v_own
     or (select count(distinct x) from unnest(p_wish_ids) x) <> cardinality(p_wish_ids) then
    perform christmas_private.fail('invalid_order');
  end if;

  set constraints public.christmas_wishes_owner_position_key deferred;
  update public.christmas_wishes w
     set position = array_position(p_wish_ids, w.id)
   where w.owner_participant_id = v_me.id;
end $$;

-- ---------------------------------------------------------------------
-- ETAPA III · SELLADO
-- ---------------------------------------------------------------------
create function public.christmas_seal_letter(p_exchange_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me      public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex      public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_partner public.christmas_participants := christmas_private.partner_of(v_me);
  v_total   int;
  v_complete int;
  v_revealed boolean := false;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.config_confirmed_at is null then
    perform christmas_private.fail('config_not_confirmed');
  end if;
  if exists (select 1 from public.christmas_letters l where l.participant_id = v_me.id and l.sealed_at is not null) then
    perform christmas_private.fail('letter_already_sealed');
  end if;

  select count(*), count(*) filter (where w.title is not null and w.reason is not null)
    into v_total, v_complete
  from public.christmas_wishes w where w.owner_participant_id = v_me.id;
  if v_total <> 3 or v_complete <> 3 then
    perform christmas_private.fail('letter_incomplete');
  end if;

  if exists (
    select 1 from public.christmas_wishes w
    where w.owner_participant_id = v_me.id and w.approx_price > v_ex.budget_max) then
    perform christmas_private.fail('price_over_budget');
  end if;

  insert into public.christmas_letters as l (participant_id, exchange_id, sealed_at)
  values (v_me.id, v_ex.id, now())
  on conflict (participant_id) do update set sealed_at = now();

  if v_partner.id is not null and exists (
    select 1 from public.christmas_letters l where l.participant_id = v_partner.id and l.sealed_at is not null) then
    update public.christmas_exchanges set letters_revealed_at = now() where id = v_ex.id;
    v_revealed := true;
  end if;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('revealed', v_revealed);
end $$;

create function public.christmas_unseal_letter(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.letters_revealed_at is not null then
    perform christmas_private.fail('letters_revealed');
  end if;
  update public.christmas_letters l set sealed_at = null
   where l.participant_id = v_me.id and l.sealed_at is not null;
  if not found then
    perform christmas_private.fail('letter_not_sealed');
  end if;
  perform christmas_private.touch(v_ex.id);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA V · ELECCIÓN SECRETA
-- ---------------------------------------------------------------------
create function public.christmas_confirm_selection(p_exchange_id uuid, p_wish_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex   public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_wish public.christmas_wishes;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.letters_revealed_at is null then
    perform christmas_private.fail('letters_not_revealed');
  end if;

  select w.* into v_wish from public.christmas_wishes w
  where w.id = p_wish_id and w.exchange_id = v_ex.id;
  if not found then
    perform christmas_private.fail('wish_not_found');
  end if;
  if v_wish.owner_participant_id = v_me.id then
    perform christmas_private.fail('cannot_choose_own_wish');
  end if;

  if exists (
    select 1 from public.christmas_selections s
    where s.chooser_participant_id = v_me.id and s.status = 'confirmed') then
    perform christmas_private.fail('selection_already_confirmed');
  end if;

  insert into public.christmas_selections as s
    (chooser_participant_id, exchange_id, wish_id, status, confirmed_at)
  values (v_me.id, v_ex.id, v_wish.id, 'confirmed', now())
  on conflict (chooser_participant_id) do update
    set wish_id = excluded.wish_id, status = 'confirmed', confirmed_at = now();

  perform christmas_private.touch(v_ex.id);
end $$;

create function public.christmas_reopen_selection(p_exchange_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_reason text := christmas_private.clean_text(p_reason);
begin
  perform christmas_private.assert_open(v_ex);
  if exists (select 1 from public.christmas_completion_confirmations c where c.exchange_id = v_ex.id) then
    perform christmas_private.fail('celebration_in_progress');
  end if;
  if v_reason is not null and char_length(v_reason) > 300 then
    perform christmas_private.fail('invalid_data');
  end if;
  update public.christmas_selections s
     set status = 'reopened', reopened_at = now(), reopen_count = reopen_count + 1, reopen_reason = v_reason
   where s.chooser_participant_id = v_me.id and s.status = 'confirmed';
  if not found then
    perform christmas_private.fail('selection_not_confirmed');
  end if;
  perform christmas_private.touch(v_ex.id);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA VI · PISTAS
-- p_kind: song | image | riddle
-- p_data: { song_title, song_artist, link_url, comment, image_path, riddle_text }
-- ---------------------------------------------------------------------
create function public.christmas_save_clue(p_exchange_id uuid, p_kind text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_clues;
  v_song_title text; v_song_artist text; v_link text; v_image text; v_riddle text;
  v_comment text := christmas_private.clean_text(p_data ->> 'comment');
begin
  perform christmas_private.assert_open(v_ex);
  if p_kind is null or p_kind not in ('song', 'image', 'riddle') then
    perform christmas_private.fail('invalid_clue_kind');
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    perform christmas_private.fail('invalid_data');
  end if;
  if not exists (select 1 from public.christmas_selections s where s.chooser_participant_id = v_me.id) then
    perform christmas_private.fail('selection_required');
  end if;
  if exists (
    select 1 from public.christmas_clues c
    where c.author_participant_id = v_me.id and c.kind = p_kind
      and c.release_at is not null and c.release_at <= now()) then
    perform christmas_private.fail('clue_already_released');
  end if;

  if p_kind = 'song' then
    v_song_title := christmas_private.clean_text(p_data ->> 'song_title');
    v_song_artist := christmas_private.clean_text(p_data ->> 'song_artist');
    v_link := christmas_private.clean_url(p_data ->> 'link_url');
  elsif p_kind = 'image' then
    v_image := christmas_private.clean_own_path(p_data ->> 'image_path', v_me, 'clues');
  else
    v_riddle := christmas_private.clean_text(p_data ->> 'riddle_text');
  end if;

  insert into public.christmas_clues as c (
    exchange_id, author_participant_id, kind, song_title, song_artist, link_url,
    comment, image_path, riddle_text)
  values (v_ex.id, v_me.id, p_kind, v_song_title, v_song_artist, v_link, v_comment, v_image, v_riddle)
  on conflict (author_participant_id, kind) do update
    set song_title = excluded.song_title,
        song_artist = excluded.song_artist,
        link_url = excluded.link_url,
        comment = excluded.comment,
        image_path = excluded.image_path,
        riddle_text = excluded.riddle_text
  returning * into v_row;

  return to_jsonb(v_row);
end $$;

-- p_release_at NULL = publicar ahora; fecha futura = programar.
-- La hora válida es siempre la del servidor.
create function public.christmas_publish_clue(p_exchange_id uuid, p_kind text, p_release_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_clues;
  v_release timestamptz;
begin
  perform christmas_private.assert_open(v_ex);
  if not exists (select 1 from public.christmas_selections s where s.chooser_participant_id = v_me.id) then
    perform christmas_private.fail('selection_required');
  end if;
  select c.* into v_row from public.christmas_clues c
  where c.author_participant_id = v_me.id and c.kind = p_kind for update;
  if not found then
    perform christmas_private.fail('clue_not_found');
  end if;
  if v_row.release_at is not null and v_row.release_at <= now() then
    perform christmas_private.fail('clue_already_released');
  end if;
  if (v_row.kind = 'song' and (v_row.song_title is null or v_row.song_artist is null))
     or (v_row.kind = 'image' and v_row.image_path is null)
     or (v_row.kind = 'riddle' and v_row.riddle_text is null) then
    perform christmas_private.fail('clue_incomplete');
  end if;

  if p_release_at is null or p_release_at <= now() then
    if p_release_at is not null and p_release_at < now() - interval '5 minutes' then
      perform christmas_private.fail('release_in_past');
    end if;
    v_release := now();
  elsif p_release_at > now() + interval '90 days' then
    perform christmas_private.fail('release_too_far');
  else
    v_release := p_release_at;
  end if;

  update public.christmas_clues c set release_at = v_release where c.id = v_row.id;

  -- Solo se avisa cuando la pista ya es visible: programar una pista no
  -- debe generar ninguna señal para el receptor.
  if v_release <= now() then
    perform christmas_private.touch(v_ex.id);
  end if;
  return jsonb_build_object('release_at', v_release);
end $$;

create function public.christmas_unpublish_clue(p_exchange_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
begin
  perform christmas_private.assert_open(v_ex);
  update public.christmas_clues c set release_at = null
   where c.author_participant_id = v_me.id and c.kind = p_kind and c.release_at > now();
  if not found then
    perform christmas_private.fail('clue_not_scheduled');
  end if;
end $$;

create function public.christmas_delete_clue(p_exchange_id uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex  public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_row public.christmas_clues;
begin
  perform christmas_private.assert_open(v_ex);
  delete from public.christmas_clues c
   where c.author_participant_id = v_me.id and c.kind = p_kind
     and (c.release_at is null or c.release_at > now())
  returning * into v_row;
  if not found then
    perform christmas_private.fail('clue_not_deletable');
  end if;
  return jsonb_build_object('image_path', v_row.image_path);
end $$;

-- ---------------------------------------------------------------------
-- ETAPA VII · DETALLE Y PREDICCIÓN (privados)
-- ---------------------------------------------------------------------
create function public.christmas_set_secret_detail(p_exchange_id uuid, p_prepared boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_note text := christmas_private.clean_text(p_note);
begin
  perform christmas_private.assert_open(v_ex);
  if v_note is not null and char_length(v_note) > 500 then
    perform christmas_private.fail('invalid_data');
  end if;
  insert into public.christmas_secret_details as d (participant_id, exchange_id, prepared_at, private_note)
  values (v_me.id, v_ex.id, case when p_prepared then now() end, v_note)
  on conflict (participant_id) do update
    set prepared_at = case when p_prepared then coalesce(d.prepared_at, now()) end,
        private_note = excluded.private_note;
end $$;

create function public.christmas_save_prediction(p_exchange_id uuid, p_wish_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_note text := christmas_private.clean_text(p_note);
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.letters_revealed_at is null then
    perform christmas_private.fail('letters_not_revealed');
  end if;
  if p_wish_id is not null and not exists (
    select 1 from public.christmas_wishes w where w.id = p_wish_id and w.owner_participant_id = v_me.id) then
    perform christmas_private.fail('invalid_prediction');
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    perform christmas_private.fail('invalid_data');
  end if;
  insert into public.christmas_predictions as pr (participant_id, exchange_id, predicted_wish_id, note)
  values (v_me.id, v_ex.id, p_wish_id, v_note)
  on conflict (participant_id) do update
    set predicted_wish_id = excluded.predicted_wish_id, note = excluded.note;
end $$;

-- ---------------------------------------------------------------------
-- ETAPA VIII · CELEBRACIÓN (confirmación bilateral)
-- ---------------------------------------------------------------------
create function public.christmas_confirm_celebration(p_exchange_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_count int;
begin
  perform christmas_private.assert_open(v_ex);
  if v_ex.config_confirmed_at is null then
    perform christmas_private.fail('config_not_confirmed');
  end if;
  if (select count(*) from public.christmas_selections s
      where s.exchange_id = v_ex.id and s.status = 'confirmed') < 2 then
    perform christmas_private.fail('selections_pending');
  end if;
  if not christmas_private.celebration_open(v_ex) then
    perform christmas_private.fail('celebration_not_open');
  end if;

  insert into public.christmas_completion_confirmations (participant_id, exchange_id)
  values (v_me.id, v_ex.id)
  on conflict (participant_id) do nothing;

  select count(*) into v_count
  from public.christmas_completion_confirmations c where c.exchange_id = v_ex.id;
  if v_count = 2 then
    update public.christmas_exchanges set completed_at = now() where id = v_ex.id;
  end if;

  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object('completed', v_count = 2);
end $$;

create function public.christmas_withdraw_celebration(p_exchange_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
begin
  perform christmas_private.assert_open(v_ex);
  delete from public.christmas_completion_confirmations c where c.participant_id = v_me.id;
  if not found then
    perform christmas_private.fail('celebration_not_confirmed');
  end if;
  perform christmas_private.touch(v_ex.id);
end $$;

-- ---------------------------------------------------------------------
-- RECUERDO FINAL (única escritura permitida tras completar)
-- ---------------------------------------------------------------------
create function public.christmas_save_memory(p_exchange_id uuid, p_reflection text, p_photo_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    public.christmas_participants := christmas_private.require_participant(p_exchange_id);
  v_ex    public.christmas_exchanges := christmas_private.lock_exchange(p_exchange_id);
  v_text  text := christmas_private.clean_text(p_reflection);
  v_photo text := christmas_private.clean_own_path(p_photo_path, v_me, 'memories');
  v_prev  text;
begin
  if v_ex.completed_at is null then
    perform christmas_private.fail('exchange_not_completed');
  end if;
  if v_text is not null and char_length(v_text) > 2000 then
    perform christmas_private.fail('invalid_data');
  end if;
  select m.photo_path into v_prev from public.christmas_memories m where m.participant_id = v_me.id;
  insert into public.christmas_memories as m (participant_id, exchange_id, reflection, photo_path)
  values (v_me.id, v_ex.id, v_text, v_photo)
  on conflict (participant_id) do update
    set reflection = excluded.reflection, photo_path = excluded.photo_path;
  perform christmas_private.touch(v_ex.id);
  return jsonb_build_object(
    'previous_photo_path', case when v_prev is distinct from v_photo then v_prev end);
end $$;

-- ---------------------------------------------------------------------
-- Privilegios: Supabase concede EXECUTE a anon por defecto en public.
-- Se revoca y solo authenticated puede invocar estas funciones.
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'christmas\_%'
  loop
    execute format('revoke all on function %s from public, anon', r.fn);
    execute format('grant execute on function %s to authenticated', r.fn);
  end loop;
end $$;

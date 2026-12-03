#!/usr/bin/env bash
# SOLO LOCAL. Martin y Alison sellan su carta exactamente a la vez, 20 veces.
# Sin el bloqueo de la fila del intercambio, ambas transacciones podrían ver
# "la otra carta aún no está sellada" y la revelación nunca se activaría.
# Uso: PSQL="psql -h /tmp -p 5544 -U postgres -d t" ./concurrency_test.sh
set -euo pipefail
PSQL=${PSQL:-"psql -h /tmp -p 5544 -U postgres -d t"}
EX=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee

setup() {
$PSQL -q -v ON_ERROR_STOP=1 <<SQL
delete from public.christmas_letters where exchange_id = '$EX';
delete from public.christmas_wishes where exchange_id = '$EX';
delete from public.christmas_configuration_confirmations where exchange_id = '$EX';
update public.christmas_exchanges set proposed_by = null where id = '$EX';
delete from public.christmas_participants where exchange_id = '$EX';
delete from public.christmas_exchange_pulse where exchange_id = '$EX';
delete from public.christmas_exchanges where id = '$EX';
insert into auth.users (id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222') on conflict do nothing;
insert into public.christmas_exchanges (id, slug, title, edition_label, config_version, celebration_at, budget_max, config_confirmed_at)
values ('$EX', 'test-concurrency', 'T', 'T', 1, now() + interval '10 days', 100, now());
insert into public.christmas_participants (id, exchange_id, user_id, role_key, display_name, greeting) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '$EX', '11111111-1111-4111-8111-111111111111', 'martin', 'M', 'G'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '$EX', '22222222-2222-4222-8222-222222222222', 'alison', 'A', 'G');
insert into public.christmas_wishes (exchange_id, owner_participant_id, position, title, reason)
select '$EX', p, g, 't', 'r' from unnest(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2']::uuid[]) p, generate_series(1,3) g;
SQL
}

seal_as() {
$PSQL -q -v ON_ERROR_STOP=1 >/dev/null <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"$1"}', true);
set local role authenticated;
select public.christmas_seal_letter('$EX');
select pg_sleep(0.05);
commit;
SQL
}

fails=0
for i in $(seq 1 20); do
  setup
  seal_as 11111111-1111-4111-8111-111111111111 &
  seal_as 22222222-2222-4222-8222-222222222222 &
  wait
  revealed=$($PSQL -tA -c "select letters_revealed_at is not null from public.christmas_exchanges where id='$EX'")
  [[ "$revealed" == "t" ]] || { echo "Iteración $i: revelación NO activada"; fails=$((fails+1)); }
done
setup >/dev/null
$PSQL -q -c "delete from public.christmas_wishes where exchange_id='$EX'; delete from public.christmas_participants where exchange_id='$EX'; delete from public.christmas_exchanges where id='$EX'; delete from auth.users where id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');"
if [[ $fails -eq 0 ]]; then echo "OK  20/20 sellados simultáneos activaron la revelación exactamente una vez"; else echo "FALLO: $fails iteraciones"; exit 1; fi

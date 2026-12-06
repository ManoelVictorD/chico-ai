-- ============ 015 — Prevenção de erros + estado `reembolsado` + código de retirada ============
--
-- Decisões do Manoel (2026-12-06, conclusão 100% do Chico Aí):
--   1. O comerciante confirma o pedido antes de preparar. Se NÃO confirmar em
--      15 MINUTOS, o pedido é cancelado automaticamente e o cliente é avisado
--      (função cancel_unconfirmed_orders, chamada pelo GitHub Actions a cada
--      5 minutos — .github/workflows/cancelamento-automatico.yml).
--   2. Código de retirada de 4 dígitos por entrega (coluna codigo_retirada
--      em deliveries, gerado no banco). O cliente vê o código no detalhe do
--      pedido; o motoboy vê no painel dele. A retirada e a entrega só avançam
--      com o código (confirm_pickup / confirm_delivery — o servidor confere).
--   3. Confirmação de recebimento pelo cliente (confirm_receipt — só o
--      cliente do pedido, só quando o pedido está 'entregue'). Registrada no
--      histórico (order_status_history.detalhe).
--   4. `reembolsado` É estado do pedido (o Manoel rejeitou a divergência da
--      007: a devolução ficava só na reclamação). Quando a devolução
--      consensual é executada (confirm_refund_sent), o pedido vai para
--      `reembolsado` — o registro na reclamação CONTINUA (os dois coexistem).
--   5. Cada confirmação (comerciante, retirada, entrega, recebimento) fica
--      registrada no histórico/auditoria (o trigger de status já registra
--      toda mudança de status; o recebimento registra uma linha no histórico
--      com detalhe).
--
-- SEGURANÇA: as funções são SECURITY DEFINER e conferem QUEM chama (só o
-- cliente do pedido confirma o recebimento; só o motoboy da entrega confirma
-- retirada/entrega com o código). cancel_unconfirmed_orders não recebe
-- parâmetro nem devolve dado de usuário — pode ser chamada com a anon key
-- pelo cron (mesmo padrão de apply_complaint_defaults, 007).
--
-- ROLLBACK: apagar as colunas/funções criadas aqui e restaurar o CHECK de
-- status sem 'reembolsado' (o CHECK antigo está na 007). As linhas de
-- histórico com detalhe continuam válidas (coluna anulável). As migrations
-- são append-only — nunca reescrever o passado.
--
-- Aplicação: workflow "Migrar Supabase" (.github/workflows/migrate-supabase.yml)
-- ou SQL Editor do painel. Idempotente (IF NOT EXISTS / DROP IF EXISTS /
-- CREATE OR REPLACE) — re-rodar é seguro.

begin;

-- ============ 1. Estado `reembolsado` no pedido ============
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
    check (status in (
      'enviado', 'confirmado', 'preparando', 'a_caminho', 'entregue',
      'cancelado', 'em_disputa', 'problema_na_entrega', 'reembolsado'
    ));

-- ============ 2. Confirmação de recebimento pelo cliente ============
alter table public.orders
  add column if not exists recebimento_confirmado_em timestamptz,
  add column if not exists recebimento_confirmado_por uuid references auth.users (id) on delete set null;

-- Histórico: coluna de detalhe para eventos que não são mudança de status
-- (ex.: "recebimento confirmado pelo cliente"). Anulável — o trigger de
-- status continua escrevendo sem detalhe.
alter table public.order_status_history
  add column if not exists detalhe text;

-- ============ 3. Código de retirada (4 dígitos) por entrega ============
alter table public.deliveries
  add column if not exists codigo_retirada text;

-- Gera o código das entregas que já existem (sem código, ficam sem — o
-- código só existe para entregas criadas depois desta migração; as antigas
-- recebem um código agora, para o painel não ficar sem).
update public.deliveries
set codigo_retirada = lpad((floor(random() * 10000))::text, 4, '0')
where codigo_retirada is null;

alter table public.deliveries
  alter column codigo_retirada set default lpad((floor(random() * 10000))::text, 4, '0'),
  alter column codigo_retirada set not null;

alter table public.deliveries
  drop constraint if exists deliveries_codigo_retirada_check;
alter table public.deliveries
  add constraint deliveries_codigo_retirada_check
    check (codigo_retirada ~ '^[0-9]{4}$');

-- ============ 4. Função: confirmar recebimento (cliente) ============
create or replace function public.confirm_receipt(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = p_order_id;
  if v_o.id is null then
    raise exception 'Pedido não encontrado.';
  end if;
  if v_o.customer_id is distinct from auth.uid() then
    raise exception 'Só o cliente do pedido pode confirmar o recebimento.';
  end if;
  if v_o.status <> 'entregue' then
    raise exception 'O recebimento só pode ser confirmado quando o pedido está entregue (status atual: %).', v_o.status;
  end if;
  if v_o.recebimento_confirmado_em is not null then
    raise exception 'O recebimento deste pedido já foi confirmado.';
  end if;

  update public.orders
  set recebimento_confirmado_em = now(),
      recebimento_confirmado_por = auth.uid(),
      updated_at = now()
  where id = p_order_id;

  -- Registro no histórico (auditoria): a confirmação fica na linha do tempo.
  insert into public.order_status_history (order_id, status_anterior, status_novo, ator, detalhe)
  values (p_order_id, 'entregue', 'entregue', auth.uid(), 'Recebimento confirmado pelo cliente.');
end;
$$;

grant execute on function public.confirm_receipt(text) to authenticated;

-- ============ 5. Função: confirmar retirada com o código (motoboy) ============
create or replace function public.confirm_pickup(p_delivery_id text, p_codigo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_d public.deliveries%rowtype;
  v_user uuid;
begin
  select * into v_d from public.deliveries where id = p_delivery_id;
  if v_d.id is null then
    raise exception 'Entrega não encontrada.';
  end if;
  select user_id into v_user from public.couriers where id = v_d.courier_id;
  if v_user is null or v_user is distinct from auth.uid() then
    raise exception 'Só o motoboy desta entrega pode confirmar a retirada.';
  end if;
  if v_d.status <> 'aceita' then
    raise exception 'A retirada só pode ser confirmada quando a entrega está aceita (status atual: %).', v_d.status;
  end if;
  if p_codigo is null or v_d.codigo_retirada is distinct from trim(p_codigo) then
    raise exception 'Código de retirada incorreto — confira o código com o comércio.';
  end if;

  -- O trigger validate_delivery_transition carimba retirado_em e valida a
  -- transição aceita -> retirado; o sync_delivery_to_order não mexe aqui.
  update public.deliveries
  set status = 'retirado', updated_at = now()
  where id = p_delivery_id;
end;
$$;

grant execute on function public.confirm_pickup(text, text) to authenticated;

-- ============ 6. Função: confirmar entrega com o código (motoboy) ============
create or replace function public.confirm_delivery(p_delivery_id text, p_codigo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_d public.deliveries%rowtype;
  v_user uuid;
begin
  select * into v_d from public.deliveries where id = p_delivery_id;
  if v_d.id is null then
    raise exception 'Entrega não encontrada.';
  end if;
  select user_id into v_user from public.couriers where id = v_d.courier_id;
  if v_user is null or v_user is distinct from auth.uid() then
    raise exception 'Só o motoboy desta entrega pode confirmar a entrega.';
  end if;
  if v_d.status <> 'a_caminho' then
    raise exception 'A entrega só pode ser confirmada quando está a caminho (status atual: %).', v_d.status;
  end if;
  if p_codigo is null or v_d.codigo_retirada is distinct from trim(p_codigo) then
    raise exception 'Código incorreto — peça o código ao cliente (está no detalhe do pedido dele).';
  end if;

  -- O trigger validate_delivery_transition carimba entregue_em; o
  -- sync_delivery_to_order leva o pedido para 'entregue' (e o trigger do
  -- pedido registra histórico + notificações).
  update public.deliveries
  set status = 'entregue', updated_at = now()
  where id = p_delivery_id;
end;
$$;

grant execute on function public.confirm_delivery(text, text) to authenticated;

-- ============ 7. Função: cancelar pedidos sem confirmação em 15 min ============
-- O pedido nasce 'enviado'. Se o comerciante não confirmar em 15 minutos,
-- o pedido é cancelado automaticamente (o cliente é avisado pelo trigger de
-- status — handle_order_status_change — com a mensagem do motivo).
-- Chamada pelo GitHub Actions a cada 5 minutos (workflow
-- cancelamento-automatico.yml) com a anon key — mesmo padrão de
-- apply_complaint_defaults (007): sem parâmetro, sem dado sensível.
create or replace function public.cancel_unconfirmed_orders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_o public.orders%rowtype;
begin
  for v_o in
    select * from public.orders
    where status = 'enviado'
      and created_at < now() - interval '15 minutes'
    order by created_at
  loop
    -- O trigger orders_status_change registra o histórico e notifica
    -- cliente + comerciante + entregador (mensagem com o motivo, ver §8).
    update public.orders
    set status = 'cancelado', updated_at = now()
    where id = v_o.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

grant execute on function public.cancel_unconfirmed_orders() to anon, authenticated;

-- ============ 8. Trigger de status: `reembolsado` + motivo do cancelamento ============
-- Reprodução da função da 003, com 2 acréscimos:
--   - 'reembolsado': tipo 'pedido_atualizado', título 'Pedido reembolsado',
--     mensagem sobre a devolução executada.
--   - cancelamento automático (enviado há mais de 15 min sem confirmação):
--     mensagem explícita com o motivo, para o cliente saber por que o pedido
--     foi cancelado.
create or replace function public.handle_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_courier_user uuid;
  v_tipo text;
  v_titulo text;
  v_msg text;
begin
  if old.status is not distinct from new.status then
    return new;
  end if;

  -- 1. Histórico (tracking).
  insert into public.order_status_history (order_id, status_anterior, status_novo, ator)
  values (new.id, old.status, new.status, auth.uid());

  -- 2. Notificações (cliente + comerciante + entregador).
  v_tipo := case new.status
    when 'confirmado' then 'pedido_confirmado'
    when 'preparando' then 'pedido_preparo'
    when 'a_caminho' then 'saiu_entrega'
    when 'entregue' then 'pedido_entregue'
    when 'cancelado' then 'pedido_cancelado'
    else 'pedido_atualizado'
  end;
  v_titulo := case new.status
    when 'confirmado' then 'Pedido confirmado'
    when 'preparando' then 'Pedido em preparo'
    when 'a_caminho' then 'Pedido saiu para entrega'
    when 'entregue' then 'Pedido entregue'
    when 'cancelado' then 'Pedido cancelado'
    when 'reembolsado' then 'Pedido reembolsado'
    else 'Pedido atualizado'
  end;
  if new.status = 'cancelado' and old.status = 'enviado'
     and old.created_at < now() - interval '15 minutes' then
    v_msg := 'Pedido ' || new.id || ' — o comércio não confirmou em 15 minutos e o pedido foi cancelado automaticamente. Você não foi cobrado.';
  elsif new.status = 'reembolsado' then
    v_msg := 'Pedido ' || new.id || ' — a devolução do valor foi executada (acordo da reclamação). Pedido reembolsado.';
  else
    v_msg := 'Pedido ' || new.id || ' — status: ' || new.status || '.';
  end if;

  if new.customer_id is not null then
    insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
    values (new.customer_id, v_tipo, v_titulo, v_msg, new.id, new.business_id);
  end if;

  select owner_id into v_owner from public.businesses where id = new.business_id;
  if v_owner is not null then
    insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
    values (v_owner, v_tipo, v_titulo, v_msg, new.id, new.business_id);
  end if;

  select c.user_id into v_courier_user
  from public.deliveries d join public.couriers c on c.id = d.courier_id
  where d.order_id = new.id;
  if v_courier_user is not null then
    insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
    values (v_courier_user, v_tipo, v_titulo, v_msg, new.id, new.business_id);
  end if;

  return new;
end;
$$;

-- ============ 9. Devolução executada => pedido `reembolsado` ============
-- Reprodução da função da 007, com UM acréscimo: quando a devolução
-- consensual é executada, o pedido vai para 'reembolsado' (o registro na
-- reclamação — devolucao_status='executada' — CONTINUA; os dois coexistem).
-- A transição dispara o trigger de status (§8): histórico + notificações.
create or replace function public.confirm_refund_sent(
  p_complaint_id text,
  p_comprovante text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c public.complaints%rowtype;
begin
  select * into v_c from public.complaints where id = p_complaint_id;
  if v_c.id is null then
    raise exception 'Reclamação não encontrada.';
  end if;
  if not public.is_business_owner(v_c.business_id) then
    raise exception 'Só o comerciante pode confirmar a devolução.';
  end if;
  if v_c.devolucao_status <> 'pendente' then
    raise exception 'Não há devolução pendente nesta reclamação.';
  end if;
  if not v_c.consentimento_comerciante or not v_c.consentimento_cliente then
    raise exception 'A devolução exige os dois consentimentos.';
  end if;

  update public.complaints
  set devolucao_status = 'executada',
      devolucao_executada_em = now(),
      updated_at = now()
  where id = p_complaint_id;

  -- O pedido vai para 'reembolsado' (só se ainda estiver em disputa — se o
  -- pedido já tiver outro estado final, a devolução fica registrada só na
  -- reclamação, sem forçar a transição).
  update public.orders
  set status = 'reembolsado', updated_at = now()
  where id = v_c.order_id and status = 'em_disputa';

  insert into public.complaint_events (complaint_id, evento, ator, detalhe)
  values (p_complaint_id, 'devolucao_executada', auth.uid(),
          'Devolução de ' || v_c.devolucao_valor_centavos || ' centavos executada (' || v_c.devolucao_forma || ')' ||
          case when p_comprovante is not null then ' — comprovante: ' || p_comprovante else '' end);

  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  values (
    v_c.customer_id, 'reembolso_consentimento', 'Devolução executada',
    'O comerciante executou a devolução de R$ ' || (v_c.devolucao_valor_centavos::numeric / 100) || '.',
    v_c.order_id, v_c.business_id
  );
end;
$$;

-- ============ 10. Realtime: histórico de status na linha do tempo ============
-- O app assina order_status_history para atualizar a linha do tempo do pedido
-- ao vivo (mesmo padrão das outras tabelas — DO aninhado idempotente).
do $$
declare
  t text;
begin
  for t in select unnest(array['order_status_history']) loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;

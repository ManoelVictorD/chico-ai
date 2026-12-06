-- ============ Migração 009 — correções do E2E + motoboys (pool visível) ============
-- Chico Aí — nascida de EVIDÊNCIA (não de palpite): o E2E 2026-12-06 ~16:00
-- encontrou três falhas reais no banco:
--   (1) place_order AMBÍGUO (PGRST203): a 008 criou uma SEGUNDA sobrecarga
--       (com p_cupom_codigo) sem remover a v3 (003) — o PostgREST não
--       consegue escolher entre as duas e NENHUM pedido é criado. A v4
--       (008) é a única assinatura que fica; a v3 é removida aqui.
--   (2) GRANTs FALTANDO nas tabelas da 006/007/008 (o mesmo bug que a 004
--       corrigiu para 001–003): sem GRANT, o RLS nem é avaliado e o REST
--       devolve 42501 ("permission denied") — o chat (order_messages) e
--       as promoções (promotions) eram inacessíveis ao app, e reclamações
--       (complaints), eventos (complaint_events) e cupons (coupons) idem.
--       As sequences novas (bigserial de 006/007/008) também precisam de
--       USAGE — o GRANT de sequences da 004 só cobria as que existiam.
--   (3) O motoboy do pool NÃO ENXERGAVA as entregas esperando aceite: o
--       RLS de deliveries só mostrava entregas já atribuídas a ele — e
--       nenhuma notificação avisava que uma entrega do pool estava
--       disponível (o tipo 'entrega_disponivel' existia no CHECK, mas
--       nada o inseria). Sem isso, a seção dos motoboys no app não
--       funcionaria: o motoboy nunca saberia que há entrega esperando.
-- Idempotente. RLS em tudo. Custo zero (Free). Rodar DEPOIS da 008.
--
-- ROLLBACK (documentado): restaurar o banco do backup do Supabase, ou:
--   CREATE OR REPLACE FUNCTION public.place_order(...v3...) — recriar a v3
--   a partir da 003; REVOKE os GRANTs abaixo; DROP POLICY
--   "deliveries_select_pool_disponiveis"; DROP TRIGGER
--   deliveries_notify_pool + DROP FUNCTION notify_pool_delivery().

begin;

-- ============ 1. place_order: uma só assinatura (a v4, com cupom) ============
-- A v3 (003, 9 argumentos, sem p_cupom_codigo) some; a v4 (008, 10
-- argumentos, com p_cupom_codigo) fica como única. O E2E e o app passam
-- a chamar sempre a v4 (p_cupom_codigo pode ser NULL).
drop function if exists public.place_order(text, jsonb, text, text, text, text, text, boolean, text);

-- ============ 2. GRANTs das tabelas 006/007/008 ============
-- Chat: só autenticado (mensagem nunca é pública — RLS + trigger mandam).
grant select, insert, update, delete on public.order_messages to authenticated;
-- Reclamações + eventos: só autenticado (partes + admin, via RLS).
grant select, insert, update, delete on public.complaints to authenticated;
grant select, insert, update, delete on public.complaint_events to authenticated;
-- Cupons: só autenticado (o cliente só vê os dele; o comerciante, os dele).
grant select, insert, update, delete on public.coupons to authenticated;
-- Promoções: leitura pública (o cliente vê o preço promocional sem login)
-- e escrita só autenticado (dono/admin, via RLS + trigger).
grant select on public.promotions to anon;
grant select, insert, update, delete on public.promotions to authenticated;
-- Sequences novas (bigserial de 006/007/008): USAGE para inserir.
grant usage, select on all sequences in schema public to anon, authenticated;

-- ============ 3. Motoboy do pool enxerga as entregas disponíveis ============
-- Policy ADICIONAL (as policies são OR): o motoboy APROVADO vê as
-- entregas do pool que estão aguardando entregador e sem entregador
-- designado — só essas (tipo='pool', status='aguardando_entregador',
-- courier_id IS NULL). Ele NÃO vê entregas de outros motoboys nem
-- pedidos de outros clientes: a policy só libera a linha da entrega
-- disponível, e o endereço do cliente fica em orders (fora desta policy).
drop policy if exists "deliveries_select_pool_disponiveis" on public.deliveries;
create policy "deliveries_select_pool_disponiveis"
  on public.deliveries for select
  using (
    tipo = 'pool'
    and status = 'aguardando_entregador'
    and courier_id is null
    and exists (
      select 1 from public.couriers c
      where c.user_id = auth.uid() and c.status = 'aprovado'
    )
  );

-- ============ 3.5. O motoboy lê o pedido da entrega dele (endereço) ============
-- Sem isso o motoboy aceita a entrega mas NÃO vê para onde entregar: o
-- RLS de orders só liberava cliente, comerciante e admin. A policy
-- adicional libera SÓ o pedido vinculado à entrega dele (endereço de
-- entrega + nome do cliente + itens + total) — nada de pedidos alheios.
-- O telefone do cliente NÃO está em orders; o contato com o cliente
-- continua pelo comerciante (chat do pedido, 006, cliente ↔ comerciante).
drop policy if exists "orders_select_courier" on public.orders;
create policy "orders_select_courier"
  on public.orders for select
  using (
    exists (
      select 1 from public.deliveries d
      join public.couriers c on c.id = d.courier_id
      where d.order_id = orders.id and c.user_id = auth.uid()
    )
  );

-- ============ 4. Avisar os motoboys do pool quando há entrega nova ============
-- Quando o comerciante solicita um motoboy do pool (insert em deliveries
-- com tipo='pool'), cada motoboy do pool APROVADO e DISPONÍVEL recebe
-- uma notificação 'entrega_disponivel' (in-app + som). Sem isso, ninguém
-- saberia que há entrega esperando aceite — o pool só funciona se os
-- motoboys forem avisados. O trigger é SECURITY DEFINER (o insert em
-- notifications passa por cima do RLS, como o de status do pedido).
create or replace function public.notify_pool_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
begin
  if new.tipo <> 'pool' then
    return new;
  end if;
  select nome into v_nome from public.businesses where id = new.business_id;
  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  select
    c.user_id,
    'entrega_disponivel',
    'Nova entrega disponível',
    'Pedido ' || new.order_id || ' (' || coalesce(v_nome, 'comércio') || ') aguarda um motoboy do pool.',
    new.order_id,
    new.business_id
  from public.couriers c
  where c.business_id is null
    and c.status = 'aprovado'
    and c.disponivel = true;
  return new;
end;
$$;

drop trigger if exists deliveries_notify_pool on public.deliveries;
create trigger deliveries_notify_pool
  after insert on public.deliveries
  for each row execute function public.notify_pool_delivery();

commit;

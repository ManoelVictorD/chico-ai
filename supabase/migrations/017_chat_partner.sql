-- ============ 017 — Chat do pedido: descobrir a outra parte ============
--
-- O chat do pedido (order_messages, 006) exige sender_id e receiver_id no
-- insert — e o trigger valida que o receiver é a outra parte do pedido.
-- O cliente conhece o business_id, mas NÃO o user id do dono do comércio
-- (businesses.owner_id não vai para o cliente); o comerciante conhece o
-- customer_id do pedido, mas o cliente não tem como descobrir o dono.
-- Esta função devolve o id da outra parte, só para quem é parte do pedido:
--   - cliente do pedido  -> owner_id do comércio;
--   - dono do comércio  -> customer_id do pedido;
--   - qualquer outro     -> null (e o insert do chat continua barrado pelo
--     trigger/RLS).
-- SECURITY DEFINER (lê businesses.owner_id, que o cliente não vê direto),
-- sem parâmetro de usuário — o chamador é sempre auth.uid().
--
-- ROLLBACK: drop function public.chat_partner_id(text).
-- Aplicação: workflow "Migrar Supabase" (.github/workflows/migrate-supabase.yml)
-- ou SQL Editor do painel. Idempotente (CREATE OR REPLACE) — re-rodar é seguro.

begin;

create or replace function public.chat_partner_id(p_order_id text)
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select case
    when o.customer_id = auth.uid() then b.owner_id
    when b.owner_id = auth.uid() then o.customer_id
    else null
  end
  from public.orders o
  join public.businesses b on b.id = o.business_id
  where o.id = p_order_id;
$$;

comment on function public.chat_partner_id(text) is
  'Outra parte do chat do pedido (cliente <-> dono do comércio). Só quem é parte do pedido recebe o id; demais recebem null.';

revoke all on function public.chat_partner_id(text) from public;
grant execute on function public.chat_partner_id(text) to anon, authenticated;

commit;

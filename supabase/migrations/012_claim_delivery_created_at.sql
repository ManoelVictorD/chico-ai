-- ============ Migração 012 — claim_delivery: created_at, não criado_em ============
-- Chico Aí — nascida de EVIDÊNCIA: o E2E 2026-12-06 ~19:27 mostrou que a
-- 011 QUEBROU o claim_delivery — `order by criado_em desc` referencia
-- uma coluna que NÃO EXISTE em `couriers` (a 003 usa `created_at`, não
-- `criado_em` — as outras tabelas usam `criado_em`). Todo aceite de
-- entrega do pool passou a falhar (400) e, em cascata, GPS, sincronização
-- do pedido e o §23 dos motoboys. Correção: `order by created_at desc,
-- id desc limit 1` (o id como desempate deixa a escolha totalmente
-- determinística mesmo com created_at igual). O arquivo 011 foi corrigido
-- junto (mesma linha), para um build limpo não reintroduzir o erro — o
-- histórico continua append-only: é esta 012 que corrige o banco já
-- aplicado. Idempotente. RLS intacto.
--
-- ROLLBACK (documentado): restaurar o banco do backup do Supabase, ou
-- recriar a função com o corpo da 011 (com criado_em — quebrado).

begin;

create or replace function public.claim_delivery(p_delivery_id text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_courier_id text;
  v_delivery_status text;
  v_delivery_tipo text;
begin
  -- DETERMINÍSTICO: vale o cadastro mais recente do motoboy. A coluna é
  -- created_at (não criado_em — a 003 usa created_at em couriers).
  select id into v_courier_id from public.couriers
  where user_id = auth.uid() and status = 'aprovado' and disponivel = true
  order by created_at desc, id desc
  limit 1;
  if v_courier_id is null then
    raise exception 'Você não é um entregador aprovado e disponível.';
  end if;

  select status, tipo into v_delivery_status, v_delivery_tipo
  from public.deliveries where id = p_delivery_id for update;
  if v_delivery_status is null then
    raise exception 'Entrega não encontrada.';
  end if;
  if v_delivery_tipo <> 'pool' then
    raise exception 'Esta entrega não é do pool.';
  end if;
  if v_delivery_status <> 'aguardando_entregador' then
    raise exception 'Esta entrega já foi aceita por outro entregador.';
  end if;

  update public.deliveries
  set courier_id = v_courier_id, status = 'aceita', updated_at = now()
  where id = p_delivery_id;
  return p_delivery_id;
end;
$$;

commit;

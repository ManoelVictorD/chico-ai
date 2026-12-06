-- ============ Migração 010 — correções do E2E (recursão de RLS + preco_vigente) ============
-- Chico Aí — nascida de EVIDÊNCIA: o E2E 2026-12-06 ~19:12 encontrou duas
-- falhas reais introduzidas pela 009 / pela 008:
--
--   (1) RECURSÃO INFINITA DE RLS (42P17): a policy `orders_select_courier`
--       (009) referencia `deliveries` diretamente — e a policy
--       `deliveries_select_parties` (003) referencia `orders`. Avaliar
--       uma chama a outra em loop: qualquer leitura/escrita que toque
--       pedido + entrega ao mesmo tempo falha com 500 ("infinite recursion
--       detected in policy"). Afetou: PATCH de status do pedido, insert
--       de entrega (o RETURNING reavalia as policies), chat do pedido e
--       posição GPS. A correção é o padrão que o próprio banco já usa
--       (`is_admin()`, `is_business_owner()`): a checagem vive numa
--       função SECURITY DEFINER — dentro dela o RLS NÃO é reavaliado
--       (roda como postgres), então o ciclo se quebra. A policy passa a
--       chamar `public.is_order_courier(orders.id)`.
--   (2) `preco_vigente` AMBÍGUO (42702): a função é `returns table
--       (preco_centavos integer, ...)` — o parâmetro de saída
--       `preco_centavos` colide com a coluna `preco_centavos` de products
--       em `select preco_centavos into v_preco ...`. O PL/pgSQL não sabe
--       se é a variável ou a coluna — e TODO `place_order` falhava (o
--       pedido nunca era criado; o erro aparecia no E2E §8). Correção:
--       qualificar a coluna (`p.preco_centavos`). O arquivo 008 foi
--       corrigido junto (mesma linha), para um build limpo não reintroduzir
--       o bug — o histórico continua append-only: é esta 010 que corrige
--       o banco já aplicado.
-- Idempotente. RLS em tudo. Custo zero (Free). Rodar DEPOIS da 009.
--
-- ROLLBACK (documentado): restaurar o banco do backup do Supabase, ou:
--   DROP POLICY "orders_select_courier" ON public.orders; DROP FUNCTION
--   public.is_order_courier(text); recriar a policy da 009 (com a
--   recursão); CREATE OR REPLACE FUNCTION public.preco_vigente(...) com
--   o corpo da 008 (ambíguo).

begin;

-- ============ 1. preco_vigente: coluna qualificada (sem ambiguidade) ============
create or replace function public.preco_vigente(p_product_id text)
returns table (preco_centavos integer, preco_original_centavos integer, promocao_id text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_preco integer;
  v_promocao_id text;
  v_preco_promo integer;
begin
  -- QUALIFICADO (p.preco_centavos): o nome da coluna de saída é igual ao
  -- da coluna da tabela — sem o alias, o PL/pgSQL devolve 42702.
  select p.preco_centavos into v_preco
  from public.products p where p.id = p_product_id;

  select pr.id,
         case when pr.tipo = 'percentual'
              then v_preco - round(v_preco * pr.desconto_percentual / 100)
              else pr.preco_promocional_centavos end
    into v_promocao_id, v_preco_promo
  from public.promotions pr
  where pr.product_id = p_product_id
    and pr.ativo = true
    and now() >= pr.data_inicio
    and now() < pr.data_fim
    and (pr.limite is null or pr.usados < pr.limite)
  order by pr.data_inicio desc
  limit 1;

  if v_promocao_id is not null then
    return query select v_preco_promo, v_preco, v_promocao_id;
  else
    return query select v_preco, v_preco, null::text;
  end if;
end;
$$;

-- ============ 2. is_order_courier: o motoboy é o entregador do pedido? ============
-- SECURITY DEFINER (como is_admin/is_business_owner): a consulta interna
-- NÃO reavalia o RLS — é isso que quebra o ciclo orders ↔ deliveries.
-- O auth.uid() continua sendo o do chamador.
create or replace function public.is_order_courier(p_order_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.deliveries d
    join public.couriers c on c.id = d.courier_id
    where d.order_id = p_order_id
      and c.user_id = auth.uid()
  );
$$;

-- ============ 3. Policy do motoboy em orders — via função (sem recursão) ============
drop policy if exists "orders_select_courier" on public.orders;
create policy "orders_select_courier"
  on public.orders for select
  using (public.is_order_courier(orders.id));

commit;

-- Chico Aí — Migração 008: promoções + place_order com promoção e cupom
-- Decisão do Manoel (2026-12-06 ~14:55): os comerciantes precisam colocar
-- PRODUTOS/ITENS EM PROMOÇÃO (acontece muito — bem estruturado, não improviso).
--
-- Regras:
-- 1. Promoção por produto/serviço: TIPO (porcentagem % OU preço promocional
--    fixo), VALOR, DATA/HORA DE INÍCIO e FIM, LIMITE opcional (quantidade
--    máxima em promoção). Ativar/desativar quando quiser.
-- 2. Preço promocional visível ao cliente (preço original riscado + selo
--    "Promoção" — a UI é do redesign; o back-end devolve o preço vigente).
-- 3. O TOTAL DO PEDIDO USA O PREÇO PROMOCIONAL, VALIDADO NO SERVIDOR:
--    o place_order aplica a promoção ATIVA e VÁLIDA no momento do pedido e
--    REJEITA preço promocional inválido (expirada, desativada, preço que não
--    bate). O cliente nunca define o preço. Se a promoção expirou entre o
--    cliente ver o preço e fechar o pedido, o pedido usa o preço NORMAL.
-- 4. EXPIRAÇÃO AUTOMÁTICA: a vigência é avaliada no momento do pedido
--    (ativo AND agora ENTRE início E fim AND limite não atingido). Quando a
--    data de fim chega, o preço volta ao normal SOZINHO — sem o comerciante
--    precisar fazer nada. Nada de promoção "esquecida" ativa para sempre.
-- 5. VALIDAÇÃO (server-side): desconto nunca deixa o preço negativo ou zero;
--    fim depois do início; a promoção só vale para produtos/serviços daquele
--    comerciante (nunca de outro); só o dono (ou admin) cria/edita/desativa
--    (RLS + trigger).
-- 6. REGISTRO E AUDITORIA: cada promoção criada/editada/desativada é
--    registrada (audit_log). O pedido registra qual promoção foi aplicada
--    (no snapshot do item) e o desconto do cupom (cupom_codigo +
--    desconto_centavos) — para cliente, comerciante e auditoria.
-- 7. CUPOM NO PEDIDO: o place_order aceita p_cupom_codigo e valida no
--    servidor (existe, é do cliente, está ativo, não expirou, não foi usado,
--    vale para este comércio ou para qualquer um). O desconto é aplicado no
--    total e o cupom é marcado como usado ATOMICAMENTE (na mesma transação).
--    O cupom é um DESCONTO — nunca retira dinheiro de ninguém.
--
-- Idempotente (IF NOT EXISTS / DROP IF EXISTS) — seguro re-rodar.

begin;

-- ============ 1. Tabela de promoções ============

create table if not exists public.promotions (
  id text primary key,
  product_id text not null references public.products (id) on delete cascade,
  business_id text not null references public.businesses (id) on delete cascade,
  -- Tipo: 'percentual' (desconto 1–99% sobre o preço) ou 'preco_fixo'
  -- (o preço promocional em centavos, menor que o preço normal).
  tipo text not null check (tipo in ('percentual', 'preco_fixo')),
  desconto_percentual integer check (desconto_percentual is null or (desconto_percentual >= 1 and desconto_percentual <= 99)),
  preco_promocional_centavos integer check (preco_promocional_centavos is null or preco_promocional_centavos >= 0),
  data_inicio timestamptz not null,
  data_fim timestamptz not null,
  -- Limite opcional: quantidade máxima de unidades vendidas em promoção.
  limite integer check (limite is null or limite >= 1),
  usados integer not null default 0 check (usados >= 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (tipo = 'percentual' and desconto_percentual is not null and preco_promocional_centavos is null)
    or (tipo = 'preco_fixo' and preco_promocional_centavos is not null and desconto_percentual is null)
  ),
  check (data_fim > data_inicio)
);

create index if not exists promotions_product_idx on public.promotions (product_id, ativo);
create index if not exists promotions_business_idx on public.promotions (business_id, ativo);

alter table public.promotions enable row level security;

-- Ler: público lê promoções de produtos de comércios ativos (para exibir o
-- preço promocional); o dono lê as suas (qualquer estado); admin lê tudo.
drop policy if exists "promotions_select_public" on public.promotions;
create policy "promotions_select_public"
  on public.promotions for select
  using (
    exists (
      select 1 from public.businesses b
      where b.id = promotions.business_id and b.status = 'ativo'
    )
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

-- Escrever: só o dono do comércio ou admin.
drop policy if exists "promotions_write_owner_or_admin" on public.promotions;
create policy "promotions_write_owner_or_admin"
  on public.promotions for all
  using (public.is_business_owner(business_id) or public.is_admin())
  with check (public.is_business_owner(business_id) or public.is_admin());

-- ============ 2. Trigger: validar a promoção ============
-- A promoção só vale para um produto/serviço DO PRÓPRIO comércio; o preço
-- promocional nunca é zero/negativo nem maior que o preço normal.

create or replace function public.validate_promotion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_business text;
  v_product_price integer;
  v_product_disponivel boolean;
begin
  select business_id, preco_centavos, disponivel
    into v_product_business, v_product_price, v_product_disponivel
  from public.products where id = new.product_id;
  if v_product_business is null then
    raise exception 'Produto não encontrado.';
  end if;
  if v_product_business <> new.business_id then
    raise exception 'A promoção só vale para produtos do próprio comércio.';
  end if;
  if new.tipo = 'preco_fixo' then
    if new.preco_promocional_centavos is null or new.preco_promocional_centavos <= 0 then
      raise exception 'O preço promocional tem que ser maior que zero.';
    end if;
    if new.preco_promocional_centavos >= v_product_price then
      raise exception 'O preço promocional tem que ser menor que o preço normal.';
    end if;
  end if;
  if new.data_fim <= new.data_inicio then
    raise exception 'A data de fim tem que ser depois da data de início.';
  end if;
  return new;
end;
$$;

drop trigger if exists promotions_validate on public.promotions;
create trigger promotions_validate
  before insert or update on public.promotions
  for each row execute function public.validate_promotion();

-- ============ 3. Pedido: registrar cupom e desconto ============

alter table public.orders
  add column if not exists cupom_codigo text,
  add column if not exists desconto_centavos integer not null default 0
    check (desconto_centavos >= 0);

-- ============ 4. Função: preço vigente de um produto (com promoção) ============
-- Devolve o preço a cobrar AGORA (promocional se houver uma promoção ativa e
-- válida, senão o preço normal) + o id da promoção aplicada (ou null).
-- A expiração é automática: fora da vigência, o preço é o normal.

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
  -- da coluna da tabela — sem o alias, o PL/pgSQL devolve 42702 e o
  -- place_order nunca cria o pedido (corrigido de fato na 010).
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

-- ============ 5. place_order v4 (promoção + cupom) ============
-- Tudo da v3 (validação, idempotência, bloqueio por assinatura, retirada/
-- entrega, pedido mínimo, comissão, taxa de entrega) + 2 novidades:
--   - promoção: cada item usa o preço vigente (promocional se válido);
--     o snapshot registra preco_original_centavos + promocao_id.
--   - p_cupom_codigo: cupom validado no servidor (do cliente, ativo, não
--     expirado, não usado, vale para este comércio ou qualquer um); o
--     desconto é aplicado no total e o cupom é marcado como usado NA MESMA
--     transação (nunca reutilizado, nunca expirado, nunca de outro cliente).

create or replace function public.place_order(
  p_business_id text,
  p_itens jsonb,
  p_pagamento text,
  p_nome_cliente text,
  p_entrega text,
  p_observacao text,
  p_pix_copia_cola text,
  p_retirada boolean default false,
  p_idempotencia text default null,
  p_cupom_codigo text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total integer := 0;
  v_subtotal integer := 0;
  v_desconto integer := 0;
  v_comissao integer := 0;
  v_comissao_pct numeric;
  v_order_id text;
  v_item jsonb;
  v_product_id text;
  v_qty integer;
  v_price integer;
  v_price_original integer;
  v_promocao_id text;
  v_name text;
  v_business_status text;
  v_plano_status text;
  v_taxa_entrega integer := 0;
  v_pedido_minimo integer := 0;
  v_aceita_entrega boolean;
  v_aceita_retirada boolean;
  v_itens_snap jsonb := '[]'::jsonb;
  v_cupom public.coupons%rowtype;
begin
  if p_pagamento not in ('pix', 'dinheiro_entrega', 'cartao_entrega', 'cartao_online') then
    raise exception 'Forma de pagamento inválida.';
  end if;
  if p_itens is null or jsonb_array_length(p_itens) = 0 then
    raise exception 'O pedido precisa de ao menos um item.';
  end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'Pedido com itens demais.';
  end if;

  -- Idempotência: retry com a mesma chave devolve o pedido que já existe.
  if p_idempotencia is not null and p_idempotencia <> '' then
    select id into v_order_id from public.orders
    where idempotencia_key = p_idempotencia
      and customer_id = auth.uid()
      and business_id = p_business_id;
    if v_order_id is not null then
      return v_order_id;
    end if;
  end if;

  select status, taxa_entrega_centavos, pedido_minimo_centavos, aceita_entrega, aceita_retirada, plano_status
    into v_business_status, v_taxa_entrega, v_pedido_minimo, v_aceita_entrega, v_aceita_retirada, v_plano_status
  from public.businesses where id = p_business_id;
  if v_business_status is null then
    raise exception 'Comércio não encontrado.';
  end if;
  if v_business_status <> 'ativo' then
    raise exception 'Comércio não está ativo.';
  end if;
  -- Bloqueio automático por assinatura irregular (cobrança automática futura).
  if v_plano_status in ('inadimplente', 'cancelado') then
    raise exception 'Comércio com assinatura irregular — regularize para receber pedidos.';
  end if;
  if p_retirada and not v_aceita_retirada then
    raise exception 'Este comércio não aceita retirada no local.';
  end if;
  if not p_retirada and not v_aceita_entrega then
    raise exception 'Este comércio não entrega — escolha retirada no local.';
  end if;

  -- Valida cada item e soma o PREÇO VIGENTE do banco (promocional se válido,
  -- senão o normal — nunca o preço que o cliente enviou).
  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_product_id := v_item ->> 'product_id';
    v_qty := (v_item ->> 'quantidade')::integer;
    if v_qty is null or v_qty < 1 or v_qty > 99 then
      raise exception 'Quantidade inválida.';
    end if;
    select nome into v_name
    from public.products
    where id = v_product_id and business_id = p_business_id and disponivel = true;
    if v_name is null then
      raise exception 'Produto indisponível ou inexistente: %', v_product_id;
    end if;
    select pv.preco_centavos, pv.preco_original_centavos, pv.promocao_id
      into v_price, v_price_original, v_promocao_id
    from public.preco_vigente(v_product_id) pv;
    v_subtotal := v_subtotal + v_price * v_qty;
    v_itens_snap := v_itens_snap || jsonb_build_object(
      'product_id', v_product_id,
      'nome', v_name,
      'preco_centavos', v_price,
      'preco_original_centavos', v_price_original,
      'promocao_id', v_promocao_id,
      'quantidade', v_qty
    );
    -- Conta o uso da promoção (limite) — na mesma transação do pedido.
    if v_promocao_id is not null then
      update public.promotions
      set usados = usados + v_qty, updated_at = now()
      where id = v_promocao_id;
    end if;
  end loop;

  -- Pedido mínimo (quando configurado) vale sobre o subtotal dos itens.
  if v_pedido_minimo > 0 and v_subtotal < v_pedido_minimo then
    raise exception 'O pedido mínimo deste comércio é de % centavos.', v_pedido_minimo;
  end if;

  -- Taxa de entrega: lida do comércio no banco; só quando é entrega.
  v_total := v_subtotal;
  if not p_retirada then
    v_total := v_total + coalesce(v_taxa_entrega, 0);
  end if;

  -- Cupom (validado no servidor — nunca aceitar um desconto inventado).
  if p_cupom_codigo is not null and p_cupom_codigo <> '' then
    select * into v_cupom from public.coupons where codigo = p_cupom_codigo;
    if v_cupom.id is null then
      raise exception 'Cupom não encontrado.';
    end if;
    if v_cupom.customer_id <> auth.uid() then
      raise exception 'Este cupom não é seu.';
    end if;
    if v_cupom.status <> 'ativo' then
      raise exception 'Cupom não está ativo (status: %).', v_cupom.status;
    end if;
    if v_cupom.validade < now() then
      raise exception 'Cupom expirado.';
    end if;
    if v_cupom.business_id is not null and v_cupom.business_id <> p_business_id then
      raise exception 'Este cupom não vale para este comércio.';
    end if;
    if v_cupom.tipo = 'percentual' then
      v_desconto := round(v_total * v_cupom.valor_percentual / 100);
    else
      v_desconto := v_cupom.valor_centavos;
    end if;
    -- O desconto nunca deixa o total negativo.
    v_desconto := least(v_desconto, v_total);
    v_total := v_total - v_desconto;
    -- Marca o cupom como usado ATOMICAMENTE (na mesma transação do pedido).
    update public.coupons
    set status = 'usado', usado_em = now(), updated_at = now()
    where id = v_cupom.id and status = 'ativo';
    if not found then
      raise exception 'Cupom já foi usado.';
    end if;
  end if;

  -- Comissão pela config vigente (0 quando não é modo comissão).
  select (value ->> 'comissao_percentual')::numeric into v_comissao_pct
  from public.app_config where key = 'monetizacao';
  if v_comissao_pct is not null and v_comissao_pct > 0 then
    if (select value ->> 'tipo' from public.app_config where key = 'monetizacao') = 'comissao_por_pedido' then
      v_comissao := round(v_subtotal * v_comissao_pct / 100);
    end if;
  end if;

  if v_total < 0 then
    raise exception 'Total inválido.';
  end if;

  v_order_id := 'PD-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(md5(random()::text), 1, 6);

  insert into public.orders (
    id, business_id, customer_id, itens, total_centavos, comissao_centavos,
    pagamento, nome_cliente, entrega, observacao, pix_copia_cola, status,
    idempotencia_key, cupom_codigo, desconto_centavos
  ) values (
    v_order_id, p_business_id, auth.uid(), v_itens_snap, v_total, v_comissao,
    p_pagamento, nullif(p_nome_cliente, ''), nullif(p_entrega, ''),
    nullif(p_observacao, ''), nullif(p_pix_copia_cola, ''), 'enviado',
    nullif(p_idempotencia, ''), nullif(p_cupom_codigo, ''), v_desconto
  );

  return v_order_id;
end;
$$;

-- ============ 6. Auditoria ============

drop trigger if exists promotions_audit on public.promotions;
create trigger promotions_audit
  after insert or update or delete on public.promotions
  for each row execute function public.log_audit();

-- ============ 7. Realtime (promoções ao vivo no catálogo) ============
-- Idempotente (só adiciona se ainda não for membro — re-rodar não falha).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'promotions'
  ) then
    alter publication supabase_realtime add table public.promotions;
  end if;
  alter table public.promotions replica identity full;
end $$;

commit;

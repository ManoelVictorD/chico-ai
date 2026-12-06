-- Chico Aí — Migração 007: reclamações, cupons e devolução consensual
-- Decisões do Manoel (2026-12-06 ~14:53–14:57):
-- - RECLAMAÇÕES (intercorrências — ponto crítico): o cliente abre uma
--   reclamação vinculada ao pedido (categoria + descrição + foto opcional).
--   O COMERCIANTE é quem DECIDE na maioria dos casos (ele avalia e escolhe
--   entre as OPÇÕES pré-definidas daquela categoria). O Manoel NUNCA media.
-- - RESOLUÇÃO AUTOMÁTICA POR PADRÃO (exceção, rede de segurança): se o
--   comerciante NÃO responder em 2 HORAS, o app aplica AUTOMATICAMENTE a
--   opção padrão daquela categoria (a mais favorável ao cliente). Nenhuma
--   reclamação fica sem resolução e o Manoel nunca precisa intervir.
-- - REABERTURA: o cliente pode reabrir UMA vez se discordar; depois disso,
--   aplica-se a regra padrão (sem ciclo infinito).
-- - NUNCA MEXER NO DINHEIRO (regra crítica, ~14:56): o app NUNCA remove
--   dinheiro de ninguém UNILATERALMENTE / À FORÇA. A resolução é CUPOM DE
--   DESCONTO, CRÉDITO no app, REENVIO/substituição ou CANCELAMENTO SEM
--   COBRANÇA — nunca reembolso em dinheiro forçado, nunca estorno
--   automático, nunca chargeback, nunca dedução.
-- - DEVOLUÇÃO CONSENSUAL DO ITEM FALTANTE É OBRIGATÓRIA (~14:57): quando o
--   comerciante E o cliente CONSENTEM (os dois concordam), a devolução do
--   valor daquele item é OBRIGATÓRIA e executada imediatamente. O
--   consentimento é explícito e registrado (comerciante escolhe a opção
--   "devolver o valor" + cliente confirma que aceita). Sem os dois, NÃO há
--   devolução em dinheiro. O valor é EXATAMENTE o do item (server-side).
-- - ESTADOS DO PEDIDO: 'em_disputa' (reclamação aberta) e 'problema_na_entrega'
--   entram na máquina de estados. 'reembolsado' NÃO entra como estado do
--   pedido — a devolução consensual é registrada na reclamação (valor, forma,
--   data, consentimentos), não como estado do pedido inteiro.
--
-- Segurança: RLS em todas as tabelas; as resoluções só acontecem por funções
-- SECURITY DEFINER (o cliente nunca decide sozinho a resolução; o comerciante
-- só escolhe entre as opções da categoria; os valores são server-side).
-- Auditoria: complaint_events (histórico) + audit_log (triggers) + notificações.
--
-- Idempotente (IF NOT EXISTS / DROP IF EXISTS) — seguro re-rodar.

begin;

-- ============ 0. Pedido: novos estados + novos tipos de notificação ============
-- 'em_disputa' (reclamação aberta) e 'problema_na_entrega' (entrega falhou).
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
    check (status in (
      'enviado', 'confirmado', 'preparando', 'a_caminho', 'entregue',
      'cancelado', 'em_disputa', 'problema_na_entrega'
    ));

-- Tipos de notificação das reclamações/cupons.
alter table public.notifications drop constraint if exists notifications_tipo_check;
alter table public.notifications
  add constraint notifications_tipo_check
    check (tipo in (
      'pedido_recebido', 'pedido_confirmado', 'pedido_preparo',
      'saiu_entrega', 'pedido_entregue', 'pedido_cancelado',
      'entrega_disponivel', 'entrega_aceita', 'entrega_retirada',
      'entrega_entregue', 'entrega_cancelada', 'pedido_atualizado',
      'nova_mensagem',
      'reclamacao_aberta', 'reclamacao_resolvida', 'reclamacao_padrao',
      'reclamacao_reaberta', 'reembolso_consentimento', 'cupom_gerado'
    ));

-- ============ 1. Cupons de desconto ============
-- A resolução das reclamações (e o cancelamento de pedido já pago). O cupom
-- NÃO tira dinheiro de ninguém — é um desconto no próximo pedido (o
-- comerciante abre mão de parte da margem futura). Uso único, validade,
-- validado no servidor (place_order, migração 008).

create table if not exists public.coupons (
  id text primary key,
  codigo text not null unique,
  customer_id uuid not null references auth.users (id) on delete cascade,
  -- Comércio a que o cupom vale (null = vale em qualquer comércio da cidade).
  business_id text references public.businesses (id) on delete set null,
  -- Tipo: 'percentual' (valor_percentual 1–100) ou 'fixo' (valor_centavos).
  tipo text not null check (tipo in ('percentual', 'fixo')),
  valor_percentual integer check (valor_percentual is null or (valor_percentual >= 1 and valor_percentual <= 100)),
  valor_centavos integer check (valor_centavos is null or valor_centavos >= 0),
  validade timestamptz not null,
  status text not null default 'ativo'
    check (status in ('ativo', 'usado', 'expirado', 'cancelado')),
  usado_em timestamptz,
  order_id_origem text references public.orders (id) on delete set null,
  -- Reclamação que gerou o cupom. A FK é criada DEPOIS da tabela complaints
  -- (ver §2.5) — coupons e complaints têm FKs circulares (coupons.complaint_id
  -- ↔ complaints.cupom_id), então uma das duas tem que ser adicionada por
  -- ALTER TABLE depois que as duas tabelas existem.
  complaint_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Um tipo usa um valor: percentual usa valor_percentual, fixo usa valor_centavos.
  check (
    (tipo = 'percentual' and valor_percentual is not null and valor_centavos is null)
    or (tipo = 'fixo' and valor_centavos is not null and valor_percentual is null)
  )
);

create index if not exists coupons_customer_idx on public.coupons (customer_id, status);
create index if not exists coupons_codigo_idx on public.coupons (codigo);
create index if not exists coupons_business_idx on public.coupons (business_id, status);

alter table public.coupons enable row level security;

-- Ler: o próprio cliente (seus cupons), o dono do comércio a que o cupom
-- vale (para ver os cupons que ele emitiu e o custo deles), ou admin.
drop policy if exists "coupons_select_own_or_merchant_or_admin" on public.coupons;
create policy "coupons_select_own_or_merchant_or_admin"
  on public.coupons for select
  using (
    customer_id = auth.uid()
    or public.is_admin()
    or (business_id is not null and public.is_business_owner(business_id))
  );

-- Sem policy de INSERT/UPDATE/DELETE para o cliente: o cupom só nasce por
-- função SECURITY DEFINER (resolução de reclamação / cancelamento) e só é
-- marcado como usado pelo place_order (também SECURITY DEFINER). Ninguém
-- cria cupom à mão nem reutiliza um cupom usado.
drop policy if exists "coupons_delete_admin" on public.coupons;
create policy "coupons_delete_admin"
  on public.coupons for delete
  using (public.is_admin());

-- ============ 2. Reclamações ============

create table if not exists public.complaints (
  id text primary key,
  order_id text not null references public.orders (id) on delete cascade,
  business_id text not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references auth.users (id) on delete cascade,
  categoria text not null check (categoria in (
    'item_errado', 'item_faltando', 'atraso', 'qualidade',
    'cancelamento', 'pagamento', 'endereco', 'outro'
  )),
  descricao text not null check (char_length(descricao) >= 2 and char_length(descricao) <= 1000),
  foto_url text,
  -- Item do pedido a que a reclamação se refere (ex.: o item faltante).
  -- É o product_id do snapshot do pedido (para calcular o valor server-side).
  item_id text,
  status text not null default 'aberta'
    check (status in (
      'aberta', 'em_analise', 'aguardando_consentimento',
      'resolvida', 'reaberta'
    )),
  -- Status do pedido antes da disputa (para restaurar na resolução).
  status_anterior text,
  -- Quantas vezes o cliente reabriu (máximo 1).
  reaberturas integer not null default 0 check (reaberturas >= 0 and reaberturas <= 1),
  -- Prazo de resposta do comerciante: 2 horas a partir da abertura/reabertura.
  -- Se expirar, o app aplica a opção padrão (apply_complaint_defaults).
  prazo_resposta_ate timestamptz not null default (now() + interval '2 hours'),
  -- Resolução escolhida (opção pré-definida da categoria).
  resolucao_opcao text,
  resolucao_mensagem text check (resolucao_mensagem is null or char_length(resolucao_mensagem) <= 500),
  -- Quem resolveu: 'comerciante' (regra) ou 'padrao' (exceção, por prazo).
  resolucao_por text check (resolucao_por is null or resolucao_por in ('comerciante', 'padrao')),
  resolved_at timestamptz,
  -- Cupom gerado pela resolução (quando a opção for cupom/crédito).
  cupom_id text references public.coupons (id) on delete set null,
  -- Devolução consensual do valor do item (só com os dois consentimentos).
  consentimento_comerciante boolean not null default false,
  consentimento_cliente boolean not null default false,
  devolucao_valor_centavos integer check (devolucao_valor_centavos is null or devolucao_valor_centavos >= 0),
  devolucao_forma text check (devolucao_forma is null or devolucao_forma in ('mp_estorno', 'pix')),
  devolucao_status text not null default 'nao_aplica'
    check (devolucao_status in ('nao_aplica', 'pendente', 'executada')),
  devolucao_executada_em timestamptz,
  devolucao_mp_refund_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists complaints_order_idx on public.complaints (order_id);
create index if not exists complaints_business_idx on public.complaints (business_id, status);
create index if not exists complaints_customer_idx on public.complaints (customer_id, status);
create index if not exists complaints_prazo_idx
  on public.complaints (prazo_resposta_ate) where status in ('aberta', 'reaberta');

alter table public.complaints enable row level security;

-- ============ 2.5. FK circular coupons.complaint_id ============
-- coupons e complaints têm FKs circulares (coupons.complaint_id ↔
-- complaints.cupom_id). A FK de complaints.cupom_id já está no CREATE TABLE
-- (coupons existe); a FK de coupons.complaint_id só pode ser criada AGORA
-- (complaints existe). Idempotente (só cria se não existir).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'coupons_complaint_id_fkey'
  ) then
    alter table public.coupons
      add constraint coupons_complaint_id_fkey
        foreign key (complaint_id) references public.complaints (id) on delete set null;
  end if;
end $$;

-- Ler: o cliente da reclamação, o dono do comércio, ou admin.
drop policy if exists "complaints_select_parties" on public.complaints;
create policy "complaints_select_parties"
  on public.complaints for select
  using (
    customer_id = auth.uid()
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

-- Sem policy de INSERT/UPDATE/DELETE para o cliente: a reclamação só nasce
-- por open_complaint e só muda por resolve_complaint / reopen / confirm
-- (funções SECURITY DEFINER, com todas as validações). Ninguém edita uma
-- reclamação direto na tabela.
drop policy if exists "complaints_delete_admin" on public.complaints;
create policy "complaints_delete_admin"
  on public.complaints for delete
  using (public.is_admin());

-- ============ 3. Histórico da reclamação (eventos) ============
-- Linha do tempo que cliente e comerciante acompanham (abriu, em análise,
-- resolvida, reaberta, padrão aplicado, consentimento). Append-only.

create table if not exists public.complaint_events (
  id bigserial primary key,
  complaint_id text not null references public.complaints (id) on delete cascade,
  evento text not null check (evento in (
    'aberta', 'em_analise', 'resolvida', 'reaberta', 'padrao_aplicado',
    'consentimento_comerciante', 'consentimento_cliente', 'devolucao_executada'
  )),
  ator uuid references auth.users (id) on delete set null,
  detalhe text check (detalhe is null or char_length(detalhe) <= 500),
  criado_em timestamptz not null default now()
);

create index if not exists complaint_events_complaint_idx
  on public.complaint_events (complaint_id, criado_em);

alter table public.complaint_events enable row level security;

-- Ler: quem pode ler a reclamação pode ler os eventos dela.
drop policy if exists "complaint_events_select_parties" on public.complaint_events;
create policy "complaint_events_select_parties"
  on public.complaint_events for select
  using (
    exists (
      select 1 from public.complaints c
      where c.id = complaint_events.complaint_id
        and (c.customer_id = auth.uid()
             or public.is_business_owner(c.business_id)
             or public.is_admin())
    )
  );

-- Sem INSERT/UPDATE/DELETE para o cliente: só as funções escrevem.

-- ============ 4. Opções de resolução por categoria ============
-- O comerciante NÃO inventa a resolução — ele escolhe entre as opções
-- pré-definidas daquela categoria. As opções NUNCA incluem reembolso em
-- dinheiro forçado; 'devolver_valor' só executa com os dois consentimentos.

create or replace function public.complaint_options(p_categoria text)
returns text[]
language plpgsql
immutable
set search_path = public
as $$
begin
  return case p_categoria
    when 'item_faltando' then array['devolver_valor', 'cupom_desconto', 'credito', 'reenviar_item']
    when 'item_errado'   then array['devolver_valor', 'cupom_desconto', 'credito', 'reenviar_item']
    when 'atraso'        then array['cupom_desconto', 'credito', 'cancelar_sem_cobranca']
    when 'qualidade'     then array['cupom_desconto', 'credito', 'reenviar_item']
    when 'cancelamento'  then array['cancelar_sem_cobranca', 'cupom_desconto', 'credito']
    when 'pagamento'     then array['devolver_valor', 'cupom_desconto', 'credito']
    when 'endereco'      then array['cupom_desconto', 'credito', 'reenviar_item']
    else array['cupom_desconto', 'credito']
  end;
end;
$$;

-- Opção padrão (a mais favorável ao cliente) — aplicada automaticamente se o
-- comerciante não responder em 2 horas. É a EXCEÇÃO, não o caminho principal.
create or replace function public.complaint_default_option(p_categoria text)
returns text
language plpgsql
immutable
set search_path = public
as $$
begin
  return case p_categoria
    when 'item_faltando' then 'cupom_desconto'
    when 'item_errado'   then 'cupom_desconto'
    when 'atraso'        then 'cupom_desconto'
    when 'qualidade'     then 'cupom_desconto'
    when 'cancelamento'  then 'cancelar_sem_cobranca'
    when 'pagamento'     then 'cupom_desconto'
    when 'endereco'      then 'cupom_desconto'
    else 'cupom_desconto'
  end;
end;
$$;

-- ============ 5. Função auxiliar: gerar um cupom (uso interno) ============
-- Código único, validade 30 dias, uso único. O valor é definido por quem chama
-- (server-side). Não é exposta ao cliente — só as funções de resolução usam.

create or replace function public.generate_coupon(
  p_customer_id uuid,
  p_business_id text,
  p_tipo text,
  p_valor_percentual integer,
  p_valor_centavos integer,
  p_order_id text,
  p_complaint_id text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_codigo text;
  v_id text;
begin
  v_codigo := 'CHICO-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  v_id := 'CP-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(md5(random()::text), 1, 6);
  insert into public.coupons (
    id, codigo, customer_id, business_id, tipo,
    valor_percentual, valor_centavos, validade, status,
    order_id_origem, complaint_id
  ) values (
    v_id, v_codigo, p_customer_id, p_business_id, p_tipo,
    p_valor_percentual, p_valor_centavos, now() + interval '30 days', 'ativo',
    p_order_id, p_complaint_id
  );
  return v_id;
end;
$$;

-- ============ 6. Abrir uma reclamação ============
-- Só o cliente do pedido. O pedido vai para 'em_disputa' (o status anterior
-- fica guardado para restaurar na resolução). Notifica o comerciante.

create or replace function public.open_complaint(
  p_order_id text,
  p_categoria text,
  p_descricao text,
  p_foto_url text default null,
  p_item_id text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_complaint_id text;
  v_business_id text;
  v_customer_id uuid;
  v_order_status text;
  v_owner_id uuid;
  v_item_price integer;
begin
  if p_categoria not in (
    'item_errado', 'item_faltando', 'atraso', 'qualidade',
    'cancelamento', 'pagamento', 'endereco', 'outro'
  ) then
    raise exception 'Categoria de reclamação inválida.';
  end if;
  if p_descricao is null or char_length(p_descricao) < 2 then
    raise exception 'Descreva o que aconteceu.';
  end if;

  select o.business_id, o.customer_id, o.status, b.owner_id
    into v_business_id, v_customer_id, v_order_status, v_owner_id
  from public.orders o
  join public.businesses b on b.id = o.business_id
  where o.id = p_order_id;
  if v_business_id is null then
    raise exception 'Pedido não encontrado.';
  end if;
  if v_customer_id <> auth.uid() then
    raise exception 'Só o cliente do pedido pode abrir uma reclamação.';
  end if;
  if v_order_status not in ('confirmado', 'preparando', 'a_caminho', 'entregue', 'problema_na_entrega') then
    raise exception 'Este pedido não pode receber reclamação (status: %).', v_order_status;
  end if;
  -- Uma reclamação aberta por pedido (evita duplicata; reabrir é o caminho).
  if exists (
    select 1 from public.complaints
    where order_id = p_order_id and status in ('aberta', 'em_analise', 'aguardando_consentimento', 'reaberta')
  ) then
    raise exception 'Já existe uma reclamação aberta para este pedido.';
  end if;

  -- Valida o item (quando informado): tem que estar no snapshot do pedido.
  if p_item_id is not null then
    select (elem ->> 'preco_centavos')::integer into v_item_price
    from public.orders o, jsonb_array_elements(o.itens) elem
    where o.id = p_order_id and elem ->> 'product_id' = p_item_id
    limit 1;
    if v_item_price is null then
      raise exception 'Item não encontrado no pedido.';
    end if;
  end if;

  v_complaint_id := 'RC-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(md5(random()::text), 1, 6);

  insert into public.complaints (
    id, order_id, business_id, customer_id, categoria, descricao, foto_url,
    item_id, status, status_anterior, prazo_resposta_ate
  ) values (
    v_complaint_id, p_order_id, v_business_id, auth.uid(), p_categoria,
    p_descricao, nullif(p_foto_url, ''), p_item_id, 'aberta', v_order_status,
    now() + interval '2 hours'
  );

  -- O pedido entra em disputa (o histórico registra a transição).
  update public.orders set status = 'em_disputa', updated_at = now() where id = p_order_id;

  insert into public.complaint_events (complaint_id, evento, ator, detalhe)
  values (v_complaint_id, 'aberta', auth.uid(), 'Reclamação aberta: ' || p_categoria);

  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  values (
    v_owner_id, 'reclamacao_aberta', 'Nova reclamação no pedido',
    'O cliente abriu uma reclamação (' || p_categoria || ') no pedido ' || p_order_id || '. Responda em até 2 horas.',
    p_order_id, v_business_id
  );

  return v_complaint_id;
end;
$$;

-- ============ 7. Resolver (o comerciante escolhe entre as opções) ============
-- O COMERCIANTE é o decisor (regra, maioria dos casos). Ele escolhe UMA opção
-- da categoria; o app executa IMEDIATAMENTE. A opção 'devolver_valor' NÃO
-- executa na hora — ela registra o consentimento do comerciante e aguarda o
-- consentimento do cliente (confirm_complaint_refund). Sem os dois, não há
-- devolução em dinheiro.

create or replace function public.resolve_complaint(
  p_complaint_id text,
  p_opcao text,
  p_mensagem text default null,
  p_valor_centavos integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c public.complaints%rowtype;
  v_order_total integer;
  v_item_price integer;
  v_item_qty integer;
  v_cupom_id text;
  v_valor integer;
begin
  select * into v_c from public.complaints where id = p_complaint_id;
  if v_c.id is null then
    raise exception 'Reclamação não encontrada.';
  end if;
  if not public.is_business_owner(v_c.business_id) and not public.is_admin() then
    raise exception 'Só o comerciante do pedido pode resolver a reclamação.';
  end if;
  if v_c.status not in ('aberta', 'em_analise', 'reaberta') then
    raise exception 'Esta reclamação não pode ser resolvida (status: %).', v_c.status;
  end if;
  if not (p_opcao = any(public.complaint_options(v_c.categoria))) then
    raise exception 'Opção inválida para a categoria %.', v_c.categoria;
  end if;

  select total_centavos into v_order_total from public.orders where id = v_c.order_id;

  -- Valor do item (server-side, do snapshot do pedido) — para as opções que
  -- devolvem/compensam o valor do item.
  if v_c.item_id is not null then
    select (elem ->> 'preco_centavos')::integer * (elem ->> 'quantidade')::integer
      into v_item_price
    from public.orders o, jsonb_array_elements(o.itens) elem
    where o.id = v_c.order_id and elem ->> 'product_id' = v_c.item_id
    limit 1;
  end if;

  if p_opcao = 'devolver_valor' then
    -- O comerciante consente (escolher a opção É o consentimento dele).
    -- O valor é EXATAMENTE o do item (ou o total, se não houver item).
    v_valor := coalesce(v_item_price, v_order_total);
    update public.complaints
    set status = 'aguardando_consentimento',
        resolucao_opcao = 'devolver_valor',
        resolucao_mensagem = nullif(p_mensagem, ''),
        resolucao_por = 'comerciante',
        consentimento_comerciante = true,
        devolucao_valor_centavos = v_valor,
        devolucao_forma = (select case when pagamento = 'cartao_online' then 'mp_estorno' else 'pix' end
                            from public.orders where id = v_c.order_id),
        devolucao_status = 'pendente',
        updated_at = now()
    where id = p_complaint_id;

    insert into public.complaint_events (complaint_id, evento, ator, detalhe)
    values (p_complaint_id, 'consentimento_comerciante', auth.uid(),
            'Comerciante escolheu devolver o valor do item (' || v_valor || ' centavos). Aguardando o cliente confirmar.');

    insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
    values (
      v_c.customer_id, 'reembolso_consentimento', 'O comerciante propôs devolver o valor',
      'O comerciante propôs devolver R$ ' || (v_valor::numeric / 100) || ' (valor do item). Confirme se você aceita.',
      v_c.order_id, v_c.business_id
    );
    return;
  end if;

  if p_opcao in ('cupom_desconto', 'credito') then
    -- Cupom: valor fixo do item (quando há item) ou 10% do total do pedido.
    -- 'credito' é um cupom de valor fixo (saldo para o próximo pedido).
    if v_item_price is not null then
      v_valor := v_item_price;
    else
      v_valor := greatest(100, round(v_order_total * 0.10));
    end if;
    if p_valor_centavos is not null and p_valor_centavos > 0 then
      -- O comerciante pode sugerir outro valor, mas nunca acima do total.
      v_valor := least(p_valor_centavos, v_order_total);
    end if;
    v_cupom_id := public.generate_coupon(
      v_c.customer_id, v_c.business_id, 'fixo', null, v_valor,
      v_c.order_id, p_complaint_id
    );
  end if;

  if p_opcao = 'cancelar_sem_cobranca' then
    -- Cancela o pedido. Se o pagamento JÁ foi capturado (cartão online com
    -- pagamento MP), o cliente recebe um cupom no valor do pedido (nunca
    -- estorno em dinheiro sem consentimento). Se não foi capturado, o cliente
    -- simplesmente não é cobrado — sem cupom.
    update public.orders set status = 'cancelado', updated_at = now() where id = v_c.order_id;
    if exists (
      select 1 from public.orders
      where id = v_c.order_id and pagamento = 'cartao_online' and mp_payment_id is not null
    ) then
      v_cupom_id := public.generate_coupon(
        v_c.customer_id, v_c.business_id, 'fixo', null, v_order_total,
        v_c.order_id, p_complaint_id
      );
    end if;
  end if;

  -- 'reenviar_item': o comerciante se compromete a reenviar (registrado; a
  -- entrega do reenvio é combinada pelo chat/WhatsApp do pedido).
  -- Em todos os casos (exceto 'devolver_valor', tratado acima), a reclamação
  -- é resolvida AGORA e o pedido volta ao status anterior à disputa.
  update public.complaints
  set status = 'resolvida',
      resolucao_opcao = p_opcao,
      resolucao_mensagem = nullif(p_mensagem, ''),
      resolucao_por = 'comerciante',
      resolved_at = now(),
      cupom_id = v_cupom_id,
      updated_at = now()
  where id = p_complaint_id;

  if p_opcao <> 'cancelar_sem_cobranca' then
    update public.orders set status = v_c.status_anterior, updated_at = now() where id = v_c.order_id;
  end if;

  insert into public.complaint_events (complaint_id, evento, ator, detalhe)
  values (p_complaint_id, 'resolvida', auth.uid(),
          'Resolvida pelo comerciante: ' || p_opcao ||
          case when v_cupom_id is not null then ' (cupom gerado)' else '' end);

  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  values (
    v_c.customer_id,
    case when v_cupom_id is not null then 'cupom_gerado' else 'reclamacao_resolvida' end,
    'Sua reclamação foi resolvida',
    'O comerciante resolveu: ' || p_opcao ||
    case when v_cupom_id is not null then ' — um cupom foi gerado para você.' else '.' end,
    v_c.order_id, v_c.business_id
  );
end;
$$;

-- ============ 8. Cliente confirma a devolução consensual ============
-- O cliente aceita a devolução do valor (o SEGUNDO consentimento). A partir
-- daqui a devolução é OBRIGATÓRIA: fica registrada como 'pendente' de
-- execução (o comerciante executa o Pix e confirma, ou a Edge Function do MP
-- executa o estorno — ver relatório). A reclamação é resolvida e o pedido
-- volta ao status anterior.

create or replace function public.confirm_complaint_refund(p_complaint_id text)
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
  if v_c.customer_id <> auth.uid() then
    raise exception 'Só o cliente pode confirmar a devolução.';
  end if;
  if v_c.status <> 'aguardando_consentimento' then
    raise exception 'Esta reclamação não está aguardando consentimento.';
  end if;
  if not v_c.consentimento_comerciante then
    raise exception 'O comerciante ainda não consentiu com a devolução.';
  end if;

  update public.complaints
  set status = 'resolvida',
      resolved_at = now(),
      consentimento_cliente = true,
      updated_at = now()
  where id = p_complaint_id;

  update public.orders set status = v_c.status_anterior, updated_at = now() where id = v_c.order_id;

  insert into public.complaint_events (complaint_id, evento, ator, detalhe)
  values (p_complaint_id, 'consentimento_cliente', auth.uid(),
          'Cliente confirmou a devolução de ' || v_c.devolucao_valor_centavos || ' centavos (' || v_c.devolucao_forma || ').');

  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  values (
    (select owner_id from public.businesses where id = v_c.business_id),
    'reembolso_consentimento', 'Cliente confirmou a devolução',
    'O cliente aceitou a devolução de R$ ' || (v_c.devolucao_valor_centavos::numeric / 100) ||
    ' (' || v_c.devolucao_forma || '). Execute a devolução e confirme no app.',
    v_c.order_id, v_c.business_id
  );
end;
$$;

-- ============ 9. Cliente rejeita a devolução consensual ============
-- O cliente não aceita devolver o valor — a reclamação volta a 'aberta' para
-- o comerciante escolher OUTRA opção (cupom/crédito/reenvio). O prazo de 2h
-- é renovado. Não é uma reabertura (não consome a única reabertura).

create or replace function public.reject_complaint_refund(p_complaint_id text)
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
  if v_c.customer_id <> auth.uid() then
    raise exception 'Só o cliente pode rejeitar a devolução.';
  end if;
  if v_c.status <> 'aguardando_consentimento' then
    raise exception 'Esta reclamação não está aguardando consentimento.';
  end if;

  update public.complaints
  set status = 'aberta',
      resolucao_opcao = null,
      resolucao_mensagem = null,
      resolucao_por = null,
      consentimento_comerciante = false,
      devolucao_valor_centavos = null,
      devolucao_forma = null,
      devolucao_status = 'nao_aplica',
      prazo_resposta_ate = now() + interval '2 hours',
      updated_at = now()
  where id = p_complaint_id;

  insert into public.complaint_events (complaint_id, evento, ator, detalhe)
  values (p_complaint_id, 'aberta', auth.uid(), 'Cliente não aceitou a devolução — comerciante deve escolher outra opção.');

  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  values (
    (select owner_id from public.businesses where id = v_c.business_id),
    'reclamacao_aberta', 'Cliente não aceitou a devolução',
    'O cliente não aceitou a devolução do valor. Escolha outra opção de resolução.',
    v_c.order_id, v_c.business_id
  );
end;
$$;

-- ============ 10. Reabrir (uma vez) ============
-- O cliente discorda da resolução e reabre UMA vez. Volta ao comerciante com
-- as mesmas opções; se o comerciante não responder em 2h, aplica-se o padrão.

create or replace function public.reopen_complaint(p_complaint_id text, p_comentario text default null)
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
  if v_c.customer_id <> auth.uid() then
    raise exception 'Só o cliente pode reabrir a reclamação.';
  end if;
  if v_c.status <> 'resolvida' then
    raise exception 'Só uma reclamação resolvida pode ser reaberta.';
  end if;
  if v_c.reaberturas >= 1 then
    raise exception 'A reclamação já foi reaberta uma vez — não é possível reabrir novamente.';
  end if;

  update public.complaints
  set status = 'reaberta',
      reaberturas = reaberturas + 1,
      resolucao_opcao = null,
      resolucao_por = null,
      resolved_at = null,
      cupom_id = null,
      prazo_resposta_ate = now() + interval '2 hours',
      updated_at = now()
  where id = p_complaint_id;

  update public.orders set status = 'em_disputa', updated_at = now() where id = v_c.order_id;

  insert into public.complaint_events (complaint_id, evento, ator, detalhe)
  values (p_complaint_id, 'reaberta', auth.uid(), coalesce(p_comentario, 'Cliente reabriu a reclamação.'));

  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  values (
    (select owner_id from public.businesses where id = v_c.business_id),
    'reclamacao_reaberta', 'Reclamação reaberta',
    'O cliente reabriu a reclamação do pedido ' || v_c.order_id || '. Responda em até 2 horas.',
    v_c.order_id, v_c.business_id
  );
end;
$$;

-- ============ 11. Padrão automático por prazo (rede de segurança) ============
-- Aplica a opção padrão da categoria às reclamações que o comerciante NÃO
-- respondeu em 2 horas. É a EXCEÇÃO (o comerciante decide na maioria dos
-- casos) — existe para nenhuma reclamação ficar sem resolução e o Manoel
-- nunca precisar intervir. Chamado por um cron (GitHub Actions, gratuito,
-- 1×/hora) e pelo app (ao abrir a lista de reclamações). Retorna quantas
-- reclamações foram resolvidas pelo padrão.

create or replace function public.apply_complaint_defaults()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c public.complaints%rowtype;
  v_count integer := 0;
  v_opcao text;
  v_cupom_id text;
  v_order_total integer;
  v_item_price integer;
  v_valor integer;
begin
  for v_c in
    select * from public.complaints
    where status in ('aberta', 'reaberta')
      and prazo_resposta_ate < now()
    order by prazo_resposta_ate
  loop
    v_opcao := public.complaint_default_option(v_c.categoria);
    v_cupom_id := null;
    select total_centavos into v_order_total from public.orders where id = v_c.order_id;

    if v_opcao = 'cupom_desconto' then
      if v_c.item_id is not null then
        select (elem ->> 'preco_centavos')::integer * (elem ->> 'quantidade')::integer
          into v_item_price
        from public.orders o, jsonb_array_elements(o.itens) elem
        where o.id = v_c.order_id and elem ->> 'product_id' = v_c.item_id
        limit 1;
        v_valor := coalesce(v_item_price, greatest(100, round(v_order_total * 0.10)));
      else
        v_valor := greatest(100, round(v_order_total * 0.10));
      end if;
      v_cupom_id := public.generate_coupon(
        v_c.customer_id, v_c.business_id, 'fixo', null, v_valor,
        v_c.order_id, v_c.id
      );
    end if;

    if v_opcao = 'cancelar_sem_cobranca' then
      update public.orders set status = 'cancelado', updated_at = now() where id = v_c.order_id;
      if exists (
        select 1 from public.orders
        where id = v_c.order_id and pagamento = 'cartao_online' and mp_payment_id is not null
      ) then
        v_cupom_id := public.generate_coupon(
          v_c.customer_id, v_c.business_id, 'fixo', null, v_order_total,
          v_c.order_id, v_c.id
        );
      end if;
    else
      update public.orders set status = v_c.status_anterior, updated_at = now() where id = v_c.order_id;
    end if;

    update public.complaints
    set status = 'resolvida',
        resolucao_opcao = v_opcao,
        resolucao_por = 'padrao',
        resolved_at = now(),
        cupom_id = v_cupom_id,
        updated_at = now()
    where id = v_c.id;

    insert into public.complaint_events (complaint_id, evento, ator, detalhe)
    values (v_c.id, 'padrao_aplicado', null,
            'Prazo de 2h expirado sem resposta do comerciante — aplicada a opção padrão: ' || v_opcao);

    insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
    values
      (v_c.customer_id, 'reclamacao_padrao', 'Sua reclamação foi resolvida',
       'O comerciante não respondeu em 2 horas — foi aplicada a resolução padrão: ' || v_opcao || '.',
       v_c.order_id, v_c.business_id),
      ((select owner_id from public.businesses where id = v_c.business_id), 'reclamacao_padrao', 'Prazo expirado — padrão aplicado',
       'Você não respondeu em 2 horas — foi aplicada a resolução padrão (' || v_opcao || ') na reclamação do pedido ' || v_c.order_id || '.',
       v_c.order_id, v_c.business_id);

    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- A função de padrão é segura para ser chamada por qualquer um (só resolve
-- reclamações vencidas, com a opção padrão — nada de sensível). O cron do
-- GitHub Actions chama via RPC com a anon key.
grant execute on function public.apply_complaint_defaults() to anon, authenticated;

-- ============ 12. Confirmar a execução da devolução (Pix) ============
-- O comerciante confirma que enviou o Pix da devolução consensual (o MP
-- estorno é executado pela Edge Function, que marca por aqui quando pronta).
-- Só o comerciante do pedido. Registra data e comprovante (se houver).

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

-- ============ 13. Auditoria ============

drop trigger if exists complaints_audit on public.complaints;
create trigger complaints_audit
  after insert or update or delete on public.complaints
  for each row execute function public.log_audit();

drop trigger if exists coupons_audit on public.coupons;
create trigger coupons_audit
  after insert or update or delete on public.coupons
  for each row execute function public.log_audit();

drop trigger if exists complaint_events_audit on public.complaint_events;
create trigger complaint_events_audit
  after insert or update or delete on public.complaint_events
  for each row execute function public.log_audit();

-- ============ 14. Realtime ============
-- Idempotente (só adiciona se ainda não for membro — re-rodar não falha).
do $$
declare
  t text;
begin
  for t in select unnest(array['complaints', 'coupons']) loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
    execute format('alter table public.%I replica identity full', t);
  end loop;
end $$;

commit;

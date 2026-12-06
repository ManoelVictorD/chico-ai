-- ============ Migração 002 — perfil do usuário + Mercado Pago ============
-- Correção pós-lançamento (dez/2026): o app é ONLINE, com back-end único
-- (Supabase), cadastro aberto (o app nasce VAZIO) e cadastros estilo iFood.
-- Esta migração:
--  1. Perfil do usuário: telefone + endereço de entrega (iFood).
--  2. Comércio: CNPJ opcional, entrega/retirada, taxa de entrega, pedido
--     mínimo, tempo de preparo, Mercado Pago (chave pública + taxa + ativo
--     + referência ao segredo no Vault — o access token NUNCA fica numa
--     coluna legível: só o UUID do segredo, que o admin cria no Vault).
--  3. Pedido: meio 'cartao_online' + ids do Mercado Pago; place_order
--     recriada (aceita 'cartao_online', soma a taxa de entrega no servidor
--     quando o pedido é para entrega, e valida o pedido mínimo).
--  4. Cadastro de comerciante (registrations): os mesmos campos novos.
--  5. Categorias base (10): o app nasce vazio de COMÉRCIOS, mas as
--     categorias precisam existir para o cadastro funcionar (FK).
-- Rodar DEPOIS da 001_init.sql. Idempotente (if not exists / on conflict).
-- NENHUM dado de seed de comércio é inserido aqui — o app nasce vazio.

begin;

-- ============ 1. Perfil do usuário (iFood) ============
alter table public.profiles
  add column if not exists telefone text,
  add column if not exists endereco text,
  add column if not exists endereco_complemento text,
  add column if not exists endereco_referencia text;

-- O trigger de signup agora lê nome, telefone e endereço dos metadados
-- do cadastro (AuthView envia no signUp). O papel continua 'morador'.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (
    id, nome, role, telefone, endereco, endereco_complemento, endereco_referencia
  )
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'nome', ''), null),
    'morador',
    coalesce(nullif(new.raw_user_meta_data ->> 'telefone', ''), null),
    coalesce(nullif(new.raw_user_meta_data ->> 'endereco', ''), null),
    coalesce(nullif(new.raw_user_meta_data ->> 'endereco_complemento', ''), null),
    coalesce(nullif(new.raw_user_meta_data ->> 'endereco_referencia', ''), null)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ============ 2. Comércio: entrega + Mercado Pago ============
alter table public.businesses
  add column if not exists cnpj text,
  add column if not exists aceita_entrega boolean not null default true,
  add column if not exists aceita_retirada boolean not null default true,
  add column if not exists taxa_entrega_centavos integer not null default 0
    check (taxa_entrega_centavos >= 0),
  add column if not exists pedido_minimo_centavos integer not null default 0
    check (pedido_minimo_centavos >= 0),
  add column if not exists tempo_preparo_min integer
    check (tempo_preparo_min is null or (tempo_preparo_min >= 1 and tempo_preparo_min <= 1440)),
  add column if not exists mp_public_key text,
  add column if not exists mp_taxa_percentual numeric(5,2)
    check (mp_taxa_percentual is null or (mp_taxa_percentual >= 0 and mp_taxa_percentual <= 30)),
  add column if not exists mp_ativo boolean not null default false,
  -- UUID do segredo no Vault do Supabase (vault.create_secret pelo admin).
  -- O access token em si NUNCA fica aqui nem vai para o cliente: só a
  -- Edge Function (service_role) lê vault.decrypted_secrets.
  add column if not exists mp_access_token_vault_id uuid,
  -- UUID do segredo do webhook no Vault (x-signature do Mercado Pago).
  -- Cada comerciante tem o seu (o webhook valida a assinatura contra os
  -- segredos de todos os comércios ativos até achar o dono do pagamento).
  add column if not exists mp_webhook_secret_vault_id uuid;

-- CNPJ opcional: quando informado, são 14 dígitos.
alter table public.businesses drop constraint if exists businesses_cnpj_formato;
alter table public.businesses
  add constraint businesses_cnpj_formato
    check (cnpj is null or cnpj ~ '^\d{14}$');

-- ============ 3. Pedido: cartão online + ids do Mercado Pago ============
alter table public.orders
  add column if not exists mp_preference_id text,
  add column if not exists mp_payment_id text,
  add column if not exists mp_status text,
  -- Link do checkout criado (init_point) — para reabrir o pagamento sem
  -- criar outra preferência, se o cliente fechar a aba do Mercado Pago.
  add column if not exists mp_init_point text;

-- O CHECK de pagamento é inline na 001 (nome orders_pagamento_check):
-- recria incluindo 'cartao_online'.
alter table public.orders drop constraint if exists orders_pagamento_check;
alter table public.orders
  add constraint orders_pagamento_check
    check (pagamento in ('pix', 'dinheiro_entrega', 'cartao_entrega', 'cartao_online'));

-- ============ 4. Cadastro de comerciante: os mesmos campos novos ============
alter table public.registrations
  add column if not exists cnpj text,
  add column if not exists foto_url text,
  add column if not exists aceita_entrega boolean not null default true,
  add column if not exists aceita_retirada boolean not null default true,
  add column if not exists taxa_entrega_centavos integer not null default 0
    check (taxa_entrega_centavos >= 0),
  add column if not exists pedido_minimo_centavos integer not null default 0
    check (pedido_minimo_centavos >= 0),
  add column if not exists tempo_preparo_min integer
    check (tempo_preparo_min is null or (tempo_preparo_min >= 1 and tempo_preparo_min <= 1440)),
  add column if not exists mp_public_key text,
  add column if not exists mp_taxa_percentual numeric(5,2)
    check (mp_taxa_percentual is null or (mp_taxa_percentual >= 0 and mp_taxa_percentual <= 30));

-- ============ 5. place_order recriada (cartão online + taxa de entrega) ============
-- Mesma regra da 001 (total calculado no servidor, preços atuais do banco,
-- snapshot dos itens, comissão pela config) + 2 novidades:
--  - aceita pagamento 'cartao_online';
--  - soma a taxa de entrega do comércio (lida DO BANCO, nunca do cliente)
--    quando o pedido é para entrega (p_retirada = false);
--  - valida o pedido mínimo do comércio (quando configurado).
-- A taxa do Mercado Pago NÃO entra no total: ela é descontada do que o
-- comércio recebe (o cliente paga o mesmo total) — ver docs do Mercado Pago.
create or replace function public.place_order(
  p_business_id text,
  p_itens jsonb,
  p_pagamento text,
  p_nome_cliente text,
  p_entrega text,
  p_observacao text,
  p_pix_copia_cola text,
  p_retirada boolean default false
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total integer := 0;
  v_comissao integer := 0;
  v_comissao_pct numeric;
  v_order_id text;
  v_item jsonb;
  v_product_id text;
  v_qty integer;
  v_price integer;
  v_name text;
  v_business_status text;
  v_taxa_entrega integer := 0;
  v_pedido_minimo integer := 0;
  v_aceita_entrega boolean;
  v_aceita_retirada boolean;
  v_itens_snap jsonb := '[]'::jsonb;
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

  select status, taxa_entrega_centavos, pedido_minimo_centavos, aceita_entrega, aceita_retirada
    into v_business_status, v_taxa_entrega, v_pedido_minimo, v_aceita_entrega, v_aceita_retirada
  from public.businesses where id = p_business_id;
  if v_business_status is null then
    raise exception 'Comércio não encontrado.';
  end if;
  if v_business_status <> 'ativo' then
    raise exception 'Comércio não está ativo.';
  end if;
  if p_retirada and not v_aceita_retirada then
    raise exception 'Este comércio não aceita retirada no local.';
  end if;
  if not p_retirada and not v_aceita_entrega then
    raise exception 'Este comércio não entrega — escolha retirada no local.';
  end if;

  -- Valida cada item e soma o preço ATUAL do banco (nunca o do cliente).
  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_product_id := v_item ->> 'product_id';
    v_qty := (v_item ->> 'quantidade')::integer;
    if v_qty is null or v_qty < 1 or v_qty > 99 then
      raise exception 'Quantidade inválida.';
    end if;
    select preco_centavos, nome into v_price, v_name
    from public.products
    where id = v_product_id and business_id = p_business_id and disponivel = true;
    if v_price is null then
      raise exception 'Produto indisponível ou inexistente: %', v_product_id;
    end if;
    v_total := v_total + v_price * v_qty;
    v_itens_snap := v_itens_snap || jsonb_build_object(
      'product_id', v_product_id,
      'nome', v_name,
      'preco_centavos', v_price,
      'quantidade', v_qty
    );
  end loop;

  -- Pedido mínimo (quando configurado) vale sobre o subtotal dos itens.
  if v_pedido_minimo > 0 and v_total < v_pedido_minimo then
    raise exception 'O pedido mínimo deste comércio é de % centavos.', v_pedido_minimo;
  end if;

  -- Comissão pela config vigente (0 quando não é modo comissão).
  -- Calculada sobre o SUBTOTAL dos itens (a taxa de entrega é custo do
  -- comércio e não entra na comissão).
  select (value ->> 'comissao_percentual')::numeric into v_comissao_pct
  from public.app_config where key = 'monetizacao';
  if v_comissao_pct is not null and v_comissao_pct > 0 then
    if (select value ->> 'tipo' from public.app_config where key = 'monetizacao') = 'comissao_por_pedido' then
      v_comissao := round(v_total * v_comissao_pct / 100);
    end if;
  end if;

  -- Taxa de entrega: lida do comércio no banco; só quando é entrega.
  if not p_retirada then
    v_total := v_total + coalesce(v_taxa_entrega, 0);
  end if;

  if v_total < 0 then
    raise exception 'Total inválido.';
  end if;

  v_order_id := 'PD-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(md5(random()::text), 1, 6);

  insert into public.orders (
    id, business_id, customer_id, itens, total_centavos, comissao_centavos,
    pagamento, nome_cliente, entrega, observacao, pix_copia_cola, status
  ) values (
    v_order_id, p_business_id, auth.uid(), v_itens_snap, v_total, v_comissao,
    p_pagamento, nullif(p_nome_cliente, ''), nullif(p_entrega, ''),
    nullif(p_observacao, ''), nullif(p_pix_copia_cola, ''), 'enviado'
  );

  return v_order_id;
end;
$$;

-- ============ 6. Trigger anti-escalação: protege o segredo do MP ============
-- O comerciante NÃO pode definir o mp_access_token_vault_id (só o admin
-- vincula o segredo do Vault ao comércio). O resto continua como na 001.
create or replace function public.prevent_business_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if new.status is distinct from old.status
     or new.verificado is distinct from old.verificado
     or new.plano_status is distinct from old.plano_status
     or new.plano_ate is distinct from old.plano_ate
     or new.owner_id is distinct from old.owner_id
     or new.mp_access_token_vault_id is distinct from old.mp_access_token_vault_id then
    raise exception 'Somente admin pode alterar status, verificação, plano, dono ou a configuração do Mercado Pago.';
  end if;
  return new;
end;
$$;

-- ============ 7. Categorias base (10) — sem elas o cadastro não funciona ============
-- O app nasce vazio de COMÉRCIOS; as categorias são só a lista de tipos
-- para o cadastro (o comerciante escolhe uma, ou sugere "outro tipo").
insert into public.categories (id, nome, icone, ordem) values
  ('padaria_lanchonete', 'Padarias & Lanchonetes', 'bread', 1),
  ('mercado_mercearia', 'Mercados & Mercearias', 'cart', 2),
  ('farmacia', 'Farmácias', 'cross', 3),
  ('restaurante_bar_pizzaria', 'Restaurantes, Bares & Pizzarias', 'plate', 4),
  ('beleza_barbearia', 'Beleza & Barbearia', 'scissors', 5),
  ('posto_gasolina', 'Posto de Gasolina', 'fuel', 6),
  ('servicos', 'Comércio & Serviços', 'wrench', 7),
  ('turismo', 'Turismo & Hospedagem', 'star', 8),
  ('utilidade_publica', 'Utilidade Pública', 'pin', 9),
  ('outros', 'Outros comércios', 'pin', 10)
on conflict (id) do nothing;

commit;

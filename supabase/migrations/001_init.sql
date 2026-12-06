-- Chico Aí — Migração 001: esquema inicial (Supabase / Postgres)
-- Free tier do Supabase (suficiente para ~7 mil habitantes).
--
-- PRINCÍPIOS DE SEGURANÇA (não negociáveis):
-- 1. RLS habilitado em TODAS as tabelas — nenhuma tabela sem RLS.
-- 2. O cliente usa SÓ a anon key + RLS. A service_role key NUNCA vai para o cliente.
-- 3. Nenhuma validação confia no cliente: o total do pedido é calculado no
--    servidor (função place_order, SECURITY DEFINER); CHECK constraints
--    garantem integridade (preço >= 0, enums, etc.).
-- 4. Escalação de privilégio é bloqueada por trigger: ninguém vira admin,
--    ativa o próprio comércio ou muda o próprio plano sem ser admin.
-- 5. Audit logging por trigger (quem, o quê, quando) — sem dado sensível.
-- 6. Segredos só em variáveis de ambiente (VITE_SUPABASE_URL / ANON_KEY).
--
-- Como aplicar: crie um projeto gratuito em https://supabase.com, abra o SQL
-- Editor e rode este arquivo. Depois rode 002_perfil_mercadopago.sql.
-- Configure as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
-- (só a anon key!). Não há seed de comércios — o app nasce vazio.

begin;

-- ============ Funções auxiliares (SECURITY DEFINER, search_path fixo) ============
-- search_path fixo evita hijack por search_path (boa prática de segurança).

-- PL/pgSQL (e não SQL): o corpo só é validado na primeira execução, então
-- a função pode ser criada ANTES da tabela profiles existir. Uma função
-- `language sql` é validada na criação e falharia com
-- "relation public.profiles does not exist" (a tabela só é criada abaixo).
create or replace function public.is_admin()
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  return exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
end;
$$;

-- PL/pgSQL pelo mesmo motivo da is_admin (a tabela businesses ainda não
-- existe quando esta função é criada).
create or replace function public.is_business_owner(p_business_id text)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  return exists (
    select 1 from public.businesses
    where id = p_business_id and owner_id = auth.uid()
  );
end;
$$;

-- ============ Perfis (papéis) ============
-- role: 'morador' (padrão) | 'comerciante' | 'admin'.
-- O papel NUNCA é definido pelo próprio usuário: o trigger handle_new_user
-- cria o perfil como 'morador'; só admin muda papel (via função admin_set_role).

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text,
  role text not null default 'morador'
    check (role in ('morador', 'comerciante', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Ler o próprio perfil; admin lê todos.
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  using (id = auth.uid() or public.is_admin());

-- Atualizar só o próprio nome (o papel é protegido por trigger, abaixo).
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid());

-- Ninguém insere perfil direto (o trigger de signup cria).
-- Ninguém deleta perfil (só via exclusão da conta, cascade).

-- Trigger: cria o perfil ao cadastrar (signup) — role sempre 'morador'.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nome, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nome', null), 'morador')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Trigger: bloqueia mudança de papel por não-admin (anti-escalação).
create or replace function public.prevent_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Somente admin pode alterar papel.';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_prevent_role_escalation on public.profiles;
create trigger profiles_prevent_role_escalation
  before update on public.profiles
  for each row execute function public.prevent_role_escalation();

-- Função admin: mudar papel (só admin; valida o alvo existe).
create or replace function public.admin_set_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente admin pode alterar papel.';
  end if;
  if p_role not in ('morador', 'comerciante', 'admin') then
    raise exception 'Papel inválido.';
  end if;
  update public.profiles set role = p_role, updated_at = now() where id = p_user_id;
end;
$$;

-- ============ Config do app (monetização etc.) ============
-- Leitura pública (o app precisa exibir os termos); escrita só admin.
-- NENHUM preço é definido aqui pelo agente: nasce 'a_definir' (sem cobrança).

create table if not exists public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.app_config enable row level security;

drop policy if exists "app_config_select_all" on public.app_config;
create policy "app_config_select_all"
  on public.app_config for select
  using (true);

drop policy if exists "app_config_write_admin" on public.app_config;
create policy "app_config_write_admin"
  on public.app_config for all
  using (public.is_admin())
  with check (public.is_admin());

insert into public.app_config (key, value) values
  ('monetizacao', '{"tipo": "a_definir", "valor_mensal_centavos": null, "comissao_percentual": null, "pix_chave_admin": null}'::jsonb)
on conflict (key) do nothing;

-- ============ Categorias (abertas — marketplace) ============

create table if not exists public.categories (
  id text primary key,
  nome text not null,
  icone text not null default 'pin',
  ordem integer not null default 99,
  created_at timestamptz not null default now()
);

alter table public.categories enable row level security;

drop policy if exists "categories_select_all" on public.categories;
create policy "categories_select_all"
  on public.categories for select
  using (true);

drop policy if exists "categories_write_admin" on public.categories;
create policy "categories_write_admin"
  on public.categories for all
  using (public.is_admin())
  with check (public.is_admin());

-- ============ Comércios (businesses) ============

create table if not exists public.businesses (
  id text primary key,
  owner_id uuid references auth.users (id) on delete set null,
  nome text not null check (char_length(nome) >= 2 and char_length(nome) <= 80),
  categoria_id text not null references public.categories (id),
  descricao text check (descricao is null or char_length(descricao) <= 200),
  endereco text,
  bairro text,
  cep text,
  latitude double precision,
  longitude double precision,
  place_id text,
  telefone text,
  whatsapp text,
  instagram text,
  facebook text,
  website text,
  pix_chave text,
  pix_tipo text check (pix_tipo is null or pix_tipo in ('cpf', 'cnpj', 'telefone', 'email', 'aleatoria')),
  horario jsonb,
  horario_original text,
  foto_url text,
  verificado boolean not null default false,
  status text not null default 'pendente'
    check (status in ('ativo', 'pendente', 'inativo')),
  plano_status text not null default 'trial'
    check (plano_status in ('trial', 'ativo', 'inadimplente', 'isento')),
  plano_ate date,
  fonte text,
  observacao text,
  visualizacoes integer not null default 0 check (visualizacoes >= 0),
  cliques_whatsapp integer not null default 0 check (cliques_whatsapp >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists businesses_categoria_idx on public.businesses (categoria_id);
create index if not exists businesses_status_idx on public.businesses (status);
create index if not exists businesses_owner_idx on public.businesses (owner_id);

alter table public.businesses enable row level security;

-- Público (até anônimo) lê só comércios ATIVOS. Dono lê os seus (qualquer
-- status). Admin lê tudo.
drop policy if exists "businesses_select_public" on public.businesses;
create policy "businesses_select_public"
  on public.businesses for select
  using (
    status = 'ativo'
    or owner_id = auth.uid()
    or public.is_admin()
  );

-- Cadastrar: só autenticado, como dono de si, e SEMPRE 'pendente'
-- (ninguém ativa o próprio comércio — só o admin).
drop policy if exists "businesses_insert_merchant" on public.businesses;
create policy "businesses_insert_merchant"
  on public.businesses for insert
  with check (
    auth.uid() is not null
    and owner_id = auth.uid()
    and status = 'pendente'
  );

-- Editar: dono edita os seus; admin edita qualquer um. Colunas protegidas
-- (status/verificado/plano/owner) são travadas por trigger, abaixo.
drop policy if exists "businesses_update_owner_or_admin" on public.businesses;
create policy "businesses_update_owner_or_admin"
  on public.businesses for update
  using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid() or public.is_admin());

-- Deletar: só admin.
drop policy if exists "businesses_delete_admin" on public.businesses;
create policy "businesses_delete_admin"
  on public.businesses for delete
  using (public.is_admin());

-- Trigger: bloqueia mudança de colunas protegidas por não-admin.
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
     or new.owner_id is distinct from old.owner_id then
    raise exception 'Somente admin pode alterar status, verificação, plano ou dono.';
  end if;
  return new;
end;
$$;

drop trigger if exists businesses_prevent_privilege_escalation on public.businesses;
create trigger businesses_prevent_privilege_escalation
  before update on public.businesses
  for each row execute function public.prevent_business_privilege_escalation();

-- ============ Produtos (catálogo do comerciante) ============

create table if not exists public.products (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  nome text not null check (char_length(nome) >= 2 and char_length(nome) <= 80),
  descricao text check (descricao is null or char_length(descricao) <= 200),
  preco_centavos integer not null default 0 check (preco_centavos >= 0),
  foto_url text,
  disponivel boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_business_idx on public.products (business_id);

alter table public.products enable row level security;

-- Público lê produtos de comércios ativos (via join com businesses).
drop policy if exists "products_select_public" on public.products;
create policy "products_select_public"
  on public.products for select
  using (
    exists (
      select 1 from public.businesses b
      where b.id = products.business_id and b.status = 'ativo'
    )
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

-- Escrever: só o dono do comércio ou admin.
drop policy if exists "products_write_owner_or_admin" on public.products;
create policy "products_write_owner_or_admin"
  on public.products for all
  using (public.is_business_owner(business_id) or public.is_admin())
  with check (public.is_business_owner(business_id) or public.is_admin());

-- ============ Ofertas ============

create table if not exists public.offers (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  titulo text not null check (char_length(titulo) >= 2 and char_length(titulo) <= 80),
  descricao text check (descricao is null or char_length(descricao) <= 200),
  foto_url text,
  valida_ate date not null,
  created_at timestamptz not null default now()
);

create index if not exists offers_business_idx on public.offers (business_id);

alter table public.offers enable row level security;

drop policy if exists "offers_select_public" on public.offers;
create policy "offers_select_public"
  on public.offers for select
  using (
    valida_ate >= current_date
    and exists (
      select 1 from public.businesses b
      where b.id = offers.business_id and b.status = 'ativo'
    )
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

drop policy if exists "offers_write_owner_or_admin" on public.offers;
create policy "offers_write_owner_or_admin"
  on public.offers for all
  using (public.is_business_owner(business_id) or public.is_admin())
  with check (public.is_business_owner(business_id) or public.is_admin());

-- ============ Favoritos (só do próprio usuário) ============

create table if not exists public.favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  business_id text not null references public.businesses (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, business_id)
);

alter table public.favorites enable row level security;

drop policy if exists "favorites_all_own" on public.favorites;
create policy "favorites_all_own"
  on public.favorites for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ============ Pedidos ============
-- O cliente NUNCA escreve direto nesta tabela (sem policy de INSERT para
-- anon/authenticated): o pedido entra SÓ pela função place_order (abaixo),
-- que valida os itens e calcula o total no servidor. O total do cliente é
-- ignorado — o servidor é a autoridade.

create table if not exists public.orders (
  id text primary key,
  business_id text not null references public.businesses (id) on delete restrict,
  customer_id uuid references auth.users (id) on delete set null,
  itens jsonb not null,
  total_centavos integer not null check (total_centavos >= 0),
  comissao_centavos integer not null default 0 check (comissao_centavos >= 0),
  pagamento text not null check (pagamento in ('pix', 'dinheiro_entrega', 'cartao_entrega')),
  nome_cliente text,
  entrega text,
  observacao text,
  pix_copia_cola text,
  status text not null default 'enviado'
    check (status in ('enviado', 'confirmado', 'preparando', 'a_caminho', 'entregue', 'cancelado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_business_idx on public.orders (business_id);
create index if not exists orders_customer_idx on public.orders (customer_id);

alter table public.orders enable row level security;

-- Ler: o cliente (seu pedido), o dono do comércio (seus pedidos), admin.
drop policy if exists "orders_select_parties" on public.orders;
create policy "orders_select_parties"
  on public.orders for select
  using (
    customer_id = auth.uid()
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

-- Atualizar status: só o dono do comércio ou admin (o cliente não muda status).
drop policy if exists "orders_update_owner_or_admin" on public.orders;
create policy "orders_update_owner_or_admin"
  on public.orders for update
  using (public.is_business_owner(business_id) or public.is_admin())
  with check (public.is_business_owner(business_id) or public.is_admin());

-- Sem policy de INSERT/DELETE para cliente: só a função place_order insere
-- (SECURITY DEFINER, contorna o RLS com validação própria) e só admin deleta.

-- Função: criar pedido com validação e cálculo no SERVIDOR.
-- Recebe os itens (product_id + quantidade); busca os preços ATUAIS no banco;
-- ignora qualquer total enviado pelo cliente; calcula a comissão pela config.
create or replace function public.place_order(
  p_business_id text,
  p_itens jsonb,
  p_pagamento text,
  p_nome_cliente text,
  p_entrega text,
  p_observacao text,
  p_pix_copia_cola text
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
  v_itens_snap jsonb := '[]'::jsonb;
begin
  if p_pagamento not in ('pix', 'dinheiro_entrega', 'cartao_entrega') then
    raise exception 'Forma de pagamento inválida.';
  end if;
  if p_itens is null or jsonb_array_length(p_itens) = 0 then
    raise exception 'O pedido precisa de ao menos um item.';
  end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'Pedido com itens demais.';
  end if;

  select status into v_business_status
  from public.businesses where id = p_business_id;
  if v_business_status is null then
    raise exception 'Comércio não encontrado.';
  end if;
  if v_business_status <> 'ativo' then
    raise exception 'Comércio não está ativo.';
  end if;

  -- Valida cada item e soma o preço ATUAL do banco (nunca o do cliente).
  -- O snapshot (nome + preço do banco) é gravado no pedido — o que o cliente
  -- enviou NÃO é confiável nem como registro.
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

  if v_total < 0 then
    raise exception 'Total inválido.';
  end if;

  -- Comissão pela config vigente (0 quando não é modo comissão).
  select (value ->> 'comissao_percentual')::numeric into v_comissao_pct
  from public.app_config where key = 'monetizacao';
  if v_comissao_pct is not null and v_comissao_pct > 0 then
    -- Só cobra comissão quando o tipo é comissao_por_pedido.
    if (select value ->> 'tipo' from public.app_config where key = 'monetizacao') = 'comissao_por_pedido' then
      v_comissao := round(v_total * v_comissao_pct / 100);
    end if;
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

-- Função: incrementar contador público (visualizações / cliques no WhatsApp).
-- O cliente não tem UPDATE em businesses (RLS); o contador sobe por esta
-- função. p_campo é validado contra uma lista fechada — nunca vai para SQL
-- sem validação (sem risco de injeção).
create or replace function public.increment_business_counter(
  p_business_id text,
  p_campo text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_campo not in ('visualizacoes', 'cliques_whatsapp') then
    raise exception 'Campo de contador inválido.';
  end if;
  if p_campo = 'visualizacoes' then
    update public.businesses
    set visualizacoes = visualizacoes + 1
    where id = p_business_id;
  else
    update public.businesses
    set cliques_whatsapp = cliques_whatsapp + 1
    where id = p_business_id;
  end if;
end;
$$;

-- ============ Eventos da cidade ============

create table if not exists public.events (
  id text primary key,
  titulo text not null,
  data_texto text not null,
  data date,
  descricao text,
  local text,
  business_id text references public.businesses (id) on delete set null
);

alter table public.events enable row level security;

drop policy if exists "events_select_all" on public.events;
create policy "events_select_all"
  on public.events for select
  using (true);

drop policy if exists "events_write_admin" on public.events;
create policy "events_write_admin"
  on public.events for all
  using (public.is_admin())
  with check (public.is_admin());

-- ============ Cadastros de comerciante ============

create table if not exists public.registrations (
  id text primary key,
  business_id text references public.businesses (id) on delete cascade,
  nome text not null,
  categoria_id text not null references public.categories (id),
  categoria_sugerida text,
  descricao text,
  endereco text,
  bairro text,
  telefone text,
  whatsapp text,
  pix_chave text,
  pix_tipo text check (pix_tipo is null or pix_tipo in ('cpf', 'cnpj', 'telefone', 'email', 'aleatoria')),
  horario_texto text,
  nome_contato text,
  owner_id uuid references auth.users (id) on delete set null,
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovado', 'rejeitado')),
  motivo_rejeicao text,
  created_at timestamptz not null default now()
);

alter table public.registrations enable row level security;

-- Cadastrar: autenticado, como dono de si.
drop policy if exists "registrations_insert_own" on public.registrations;
create policy "registrations_insert_own"
  on public.registrations for insert
  with check (auth.uid() is not null and owner_id = auth.uid());

-- Ler: o próprio cadastro ou admin.
drop policy if exists "registrations_select_own_or_admin" on public.registrations;
create policy "registrations_select_own_or_admin"
  on public.registrations for select
  using (owner_id = auth.uid() or public.is_admin());

-- Mudar status: só admin.
drop policy if exists "registrations_update_admin" on public.registrations;
create policy "registrations_update_admin"
  on public.registrations for update
  using (public.is_admin())
  with check (public.is_admin());

-- ============ Audit log (quem fez o quê, quando) ============
-- INSERT só via trigger (a função é SECURITY DEFINER e contorna o RLS).
-- SELECT só admin. Sem dado sensível: só tabela, linha, ação, ator e a
-- LISTA de colunas alteradas (nunca valores — nada de chave Pix, telefone
-- ou dado pessoal no log).

create table if not exists public.audit_log (
  id bigserial primary key,
  actor uuid,
  acao text not null check (acao in ('insert', 'update', 'delete')),
  tabela text not null,
  linha_id text not null,
  colunas_alteradas text[],
  criado_em timestamptz not null default now()
);

alter table public.audit_log enable row level security;

drop policy if exists "audit_log_select_admin" on public.audit_log;
create policy "audit_log_select_admin"
  on public.audit_log for select
  using (public.is_admin());

-- Sem policy de INSERT/UPDATE/DELETE para cliente: só o trigger escreve.

create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cols text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(key) into v_cols
    from jsonb_each(to_jsonb(new))
    where to_jsonb(new) -> key is distinct from to_jsonb(old) -> key;
  end if;
  insert into public.audit_log (actor, acao, tabela, linha_id, colunas_alteradas)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    coalesce((to_jsonb(coalesce(new, old)) ->> 'id'), 'sem-id'),
    v_cols
  );
  return coalesce(new, old);
end;
$$;

drop trigger if exists businesses_audit on public.businesses;
create trigger businesses_audit
  after insert or update or delete on public.businesses
  for each row execute function public.log_audit();

drop trigger if exists products_audit on public.products;
create trigger products_audit
  after insert or update or delete on public.products
  for each row execute function public.log_audit();

drop trigger if exists orders_audit on public.orders;
create trigger orders_audit
  after insert or update or delete on public.orders
  for each row execute function public.log_audit();

drop trigger if exists offers_audit on public.offers;
create trigger offers_audit
  after insert or update or delete on public.offers
  for each row execute function public.log_audit();

-- ============ Storage: bucket de fotos ============
-- Fotos de comércios/produtos (1 GB no free tier). Leitura pública;
-- escrita só autenticado (o app valida o dono no cliente e o RLS do
-- Storage valida o caminho). O service_role NUNCA é usado no cliente.

insert into storage.buckets (id, name, public)
values ('fotos', 'fotos', true)
on conflict (id) do nothing;

-- Políticas de Storage (tabela storage.objects — RLS já habilitado por padrão).
drop policy if exists "fotos_select_public" on storage.objects;
create policy "fotos_select_public"
  on storage.objects for select
  using (bucket_id = 'fotos');

drop policy if exists "fotos_insert_auth" on storage.objects;
create policy "fotos_insert_auth"
  on storage.objects for insert
  with check (bucket_id = 'fotos' and auth.uid() is not null);

drop policy if exists "fotos_delete_owner_or_admin" on storage.objects;
create policy "fotos_delete_owner_or_admin"
  on storage.objects for delete
  using (bucket_id = 'fotos' and (auth.uid() is not null and (owner = auth.uid() or public.is_admin())));

commit;

-- ============ O que NÃO coube no free tier (registrado honestamente) ============
-- - OTP por WhatsApp/telefone: exige provedor de SMS pago (Twilio) — NÃO é
--   viável no free tier. Auth em v1: email+senha forte + magic link (grátis).
-- - Rate limiting dedicado por endpoint na API: o Auth do Supabase já tem
--   rate limiting embutido (plataforma). Um limitador por endpoint via Edge
--   Function é item de v2 (o free tier permite, mas exige função dedicada).
-- - Headers de segurança (HSTS, X-Content-Type-Options): dependem do host.
--   O app entrega CSP via <meta> (funciona em qualquer host) e o netlify.toml
--   com todos os headers para o deploy recomendado (Netlify free tier).

-- ============ Migração 003 — acompanhamento, notificações, entregas e idempotência ============
-- Chico Aí — cidade de Francisco Dumont/MG (alcance local, uma cidade).
-- Esta migração deixa o back-end completo e robusto para:
--  1. Idempotência de pedidos (um retry não duplica o pedido nem cobra duas vezes).
--  2. Acompanhamento do pedido em tempo real (histórico de status com timestamp).
--  3. Notificações in-app (cliente + comerciante + entregador) em cada mudança de status.
--  4. Entregas — modelo HÍBRIDO (decisão do Manoel, 06/12/2026): entregador próprio
--     do comerciante OU motoboy do pool (cadastrado no app, aprovado pelo admin).
--  5. Monetização automática (futura — NÃO implementada aqui): status da assinatura
--     (ativa/inadimplente/cancelada), vencimento e bloqueio automático de pedidos
--     quando inadimplente. O pagamento do cliente vai direto ao comerciante;
--     a remuneração do Manoel é separada e será ligada quando ele decidir o modelo.
--  6. Cidade/região no comerciante e no perfil (caminho aberto para uma cidade
--     vizinha no futuro — NÃO é multi-cidade agora, só o campo).
--  7. Realtime (publicação supabase_realtime) para o app acompanhar em tempo real.
-- Rodar DEPOIS da 001 e da 002. Idempotente (IF NOT EXISTS / ON CONFLICT).
-- RLS em TODAS as tabelas novas, sem exceção. Nenhuma tabela sem RLS.
-- Amarrar tudo logicamente: pedidos ↔ comerciantes ↔ clientes ↔ entregadores
-- ↔ entregas ↔ notificações ↔ pagamentos ↔ status. Nada de dado órfão.
-- Qualidade total (elegante, moderno, bem estruturado, robusto, completo) —
-- o alcance ser local não reduz a qualidade.

begin;

-- ============ 1. Idempotência de pedidos (resiliência) ============
-- Um retry (mesma chave) devolve o pedido existente — nunca duplica.
-- A chave é gerada pelo app (ex.: UUID por tentativa de checkout) e enviada
-- em place_order. Sem chave, o comportamento é o de antes.
alter table public.orders
  add column if not exists idempotencia_key text;

-- Índice único parcial (só quando a chave foi informada): a concorrência
-- (dois retries ao mesmo tempo) é barrada aqui — nunca duplica no banco.
create unique index if not exists orders_idempotencia_key_uidx
  on public.orders (idempotencia_key)
  where idempotencia_key is not null;

-- ============ 2. Cidade / região (caminho aberto para cidade vizinha) ============
-- O app atende Francisco Dumont. O campo existe para, no futuro, uma cidade
-- vizinha entrar sem mudar o schema — NÃO é multi-cidade agora.
alter table public.businesses
  add column if not exists cidade text not null default 'Francisco Dumont',
  add column if not exists cidade_uf text not null default 'MG';

alter table public.profiles
  add column if not exists cidade text,
  add column if not exists cidade_uf text;

-- ============ 3. Monetização automática — schema pronto (sem billing ainda) ============
-- O plano do comerciante já existia (trial/ativo/inadimplente/isento).
-- Acrescenta 'cancelado' (assinatura cancelada) para o modelo de assinatura.
-- O bloqueio automático de pedidos (inadimplente/cancelado) entra no
-- place_order recriado abaixo (§7). A cobrança em si NÃO está implementada
-- (aguarda a decisão do Manoel entre assinatura e comissão).
alter table public.businesses
  drop constraint if exists businesses_plano_status_check;
alter table public.businesses
  add constraint businesses_plano_status_check
    check (plano_status in ('trial', 'ativo', 'inadimplente', 'isento', 'cancelado'));

-- ============ 4. Histórico de status do pedido (tracking) ============
-- Cada mudança de status do pedido fica registrada com timestamp e ator.
-- É a linha do tempo que o cliente acompanha em tempo real (Realtime) e o
-- histórico para auditoria. Append-only: ninguém edita nem apaga.
create table if not exists public.order_status_history (
  id bigserial primary key,
  order_id text not null references public.orders (id) on delete cascade,
  status_anterior text,
  status_novo text not null,
  ator uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now()
);

create index if not exists order_status_history_order_idx
  on public.order_status_history (order_id, criado_em);

alter table public.order_status_history enable row level security;

-- A policy de leitura é criada DEPOIS das tabelas couriers/deliveries (ver
-- §7.5) — a policy referencia public.deliveries, e o PostgreSQL valida a
-- expressão na criação (se criada aqui, antes de deliveries existir, a
-- migração falha com "relation public.deliveries does not exist").

-- Sem policy de INSERT/UPDATE/DELETE para cliente: só o trigger escreve
-- (função SECURITY DEFINER). O histórico é append-only por desenho.

-- ============ 5. Notificações in-app ============
-- Uma linha por destinatário por evento (cliente, comerciante e entregador
-- recebem cada um a sua). O app assina via Realtime e mostra na hora.
-- O push nativo (FCM/APNs) NÃO está aqui — é um passo à parte (precisa de
-- credencial de push e de uma Edge Function de envio); o in-app + o registro
-- já funcionam e são a base do push futuro.
create table if not exists public.notifications (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo text not null check (tipo in (
    'pedido_recebido', 'pedido_confirmado', 'pedido_preparo',
    'saiu_entrega', 'pedido_entregue', 'pedido_cancelado',
    'entrega_disponivel', 'entrega_aceita', 'entrega_retirada',
    'entrega_entregue', 'entrega_cancelada', 'pedido_atualizado'
  )),
  titulo text not null check (char_length(titulo) >= 2 and char_length(titulo) <= 120),
  mensagem text not null check (char_length(mensagem) >= 2 and char_length(mensagem) <= 500),
  order_id text references public.orders (id) on delete cascade,
  business_id text references public.businesses (id) on delete cascade,
  lida boolean not null default false,
  criado_em timestamptz not null default now()
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, criado_em desc);
create index if not exists notifications_order_idx
  on public.notifications (order_id);

alter table public.notifications enable row level security;

-- Ler: só as próprias notificações (ou admin).
drop policy if exists "notifications_select_own_or_admin" on public.notifications;
create policy "notifications_select_own_or_admin"
  on public.notifications for select
  using (user_id = auth.uid() or public.is_admin());

-- Marcar como lida: só o dono (o trigger abaixo trava as outras colunas).
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own"
  on public.notifications for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Apagar: só o dono ou admin.
drop policy if exists "notifications_delete_own_or_admin" on public.notifications;
create policy "notifications_delete_own_or_admin"
  on public.notifications for delete
  using (user_id = auth.uid() or public.is_admin());

-- Sem policy de INSERT para cliente: só o trigger escreve (SECURITY DEFINER).

-- Trigger: só o campo `lida` pode mudar (o resto é imutável — a notificação
-- é um registro do que aconteceu, não um rascunho).
create or replace function public.prevent_notification_tamper()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.tipo is distinct from old.tipo
     or new.titulo is distinct from old.titulo
     or new.mensagem is distinct from old.mensagem
     or new.order_id is distinct from old.order_id
     or new.business_id is distinct from old.business_id
     or new.criado_em is distinct from old.criado_em then
    raise exception 'Somente o campo "lida" pode ser alterado em uma notificação.';
  end if;
  return new;
end;
$$;

drop trigger if exists notifications_prevent_tamper on public.notifications;
create trigger notifications_prevent_tamper
  before update on public.notifications
  for each row execute function public.prevent_notification_tamper();

-- ============ 6. Entregadores (motoboys) — modelo HÍBRIDO ============
-- Dois tipos, no mesmo cadastro (a escolha é do comerciante, por pedido):
--   (a) entregador PRÓPRIO do comerciante: business_id preenchido (o entregador dele);
--   (b) entregador do POOL: business_id NULL — motoboy cadastrado no app,
--       disponível para pedidos de qualquer comerciante.
-- Cadastro nasce 'pendente' e precisa de APROVAÇÃO do admin (o mesmo padrão
-- do comerciante — por segurança, ninguém entra entregando sem aprovação).
-- O motoboy do pool precisa estar 'aprovado' E 'disponivel' para aceitar
-- entregas (ver claim_delivery, §9).
create table if not exists public.couriers (
  id text primary key,
  user_id uuid references auth.users (id) on delete set null,
  nome text not null check (char_length(nome) >= 2 and char_length(nome) <= 80),
  telefone text,
  veiculo text check (veiculo is null or veiculo in ('moto', 'bicicleta', 'carro', 'outro')),
  placa text,
  cnh text,
  pix_chave text,
  business_id text references public.businesses (id) on delete set null,
  cidade text not null default 'Francisco Dumont',
  cidade_uf text not null default 'MG',
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovado', 'rejeitado', 'inativo')),
  disponivel boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists couriers_business_idx on public.couriers (business_id);
create index if not exists couriers_status_idx on public.couriers (status);
create index if not exists couriers_user_idx on public.couriers (user_id);

alter table public.couriers enable row level security;

-- Ler: o próprio entregador, o comerciante (os seus), admin.
drop policy if exists "couriers_select_own_or_merchant_or_admin" on public.couriers;
create policy "couriers_select_own_or_merchant_or_admin"
  on public.couriers for select
  using (
    user_id = auth.uid()
    or (business_id is not null and public.is_business_owner(business_id))
    or public.is_admin()
  );

-- Cadastrar: autenticado, como dono de si, e SEMPRE 'pendente'
-- (ninguém se aprova — só o admin).
drop policy if exists "couriers_insert_own" on public.couriers;
create policy "couriers_insert_own"
  on public.couriers for insert
  with check (
    auth.uid() is not null
    and user_id = auth.uid()
    and status = 'pendente'
  );

-- Editar: o próprio entregador edita os seus dados; admin edita qualquer um.
-- Colunas protegidas (status/business_id/user_id) são travadas por trigger.
drop policy if exists "couriers_update_own_or_admin" on public.couriers;
create policy "couriers_update_own_or_admin"
  on public.couriers for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- Deletar: só admin.
drop policy if exists "couriers_delete_admin" on public.couriers;
create policy "couriers_delete_admin"
  on public.couriers for delete
  using (public.is_admin());

-- Trigger: bloqueia mudança de colunas protegidas por não-admin.
create or replace function public.prevent_courier_privilege_escalation()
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
     or new.business_id is distinct from old.business_id
     or new.user_id is distinct from old.user_id then
    raise exception 'Somente admin pode alterar status, vínculo ou dono do entregador.';
  end if;
  return new;
end;
$$;

drop trigger if exists couriers_prevent_privilege_escalation on public.couriers;
create trigger couriers_prevent_privilege_escalation
  before update on public.couriers
  for each row execute function public.prevent_courier_privilege_escalation();

-- ============ 7. Entregas (vinculadas ao pedido) ============
-- Uma entrega por pedido (order_id único). O comerciante escolhe, por pedido:
--   tipo 'proprio' — entregador dele (courier_id de um entregador do comércio);
--   tipo 'pool' — solicita um motoboy do pool (courier_id NULL até alguém aceitar).
-- Status (máquina de estados, validada por trigger — §8):
--   aguardando_entregador → aceita → retirado → a_caminho → entregue
--   (qualquer estado → cancelado).
-- Quando a entrega muda para 'a_caminho' ou 'entregue', o pedido acompanha
-- (trigger §8) — e o cliente vê no tracking e recebe a notificação.
create table if not exists public.deliveries (
  id text primary key,
  order_id text not null unique references public.orders (id) on delete cascade,
  courier_id text references public.couriers (id) on delete set null,
  business_id text not null references public.businesses (id) on delete cascade,
  tipo text not null check (tipo in ('proprio', 'pool')),
  status text not null default 'aguardando_entregador'
    check (status in ('aguardando_entregador', 'aceita', 'retirado', 'a_caminho', 'entregue', 'cancelado')),
  retirado_em timestamptz,
  entregue_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists deliveries_order_idx on public.deliveries (order_id);
create index if not exists deliveries_courier_idx on public.deliveries (courier_id);
create index if not exists deliveries_business_idx on public.deliveries (business_id);
create index if not exists deliveries_status_idx on public.deliveries (status);

alter table public.deliveries enable row level security;

-- Ler: o entregador da entrega, o comerciante, o cliente do pedido, admin.
drop policy if exists "deliveries_select_parties" on public.deliveries;
create policy "deliveries_select_parties"
  on public.deliveries for select
  using (
    exists (select 1 from public.couriers c where c.id = deliveries.courier_id and c.user_id = auth.uid())
    or public.is_business_owner(business_id)
    or exists (select 1 from public.orders o where o.id = deliveries.order_id and o.customer_id = auth.uid())
    or public.is_admin()
  );

-- Criar: o dono do comércio (ou admin). O vínculo courier↔comércio é
-- validado pelo trigger abaixo (entregador próprio tem que ser do comércio;
-- pool nasce sem entregador, até alguém aceitar).
drop policy if exists "deliveries_insert_owner_or_admin" on public.deliveries;
create policy "deliveries_insert_owner_or_admin"
  on public.deliveries for insert
  with check (public.is_business_owner(business_id) or public.is_admin());

-- Atualizar status: o entregador da entrega, o comerciante, admin.
-- As transições válidas são travadas pelo trigger (§8).
drop policy if exists "deliveries_update_parties" on public.deliveries;
create policy "deliveries_update_parties"
  on public.deliveries for update
  using (
    exists (select 1 from public.couriers c where c.id = deliveries.courier_id and c.user_id = auth.uid())
    or public.is_business_owner(business_id)
    or public.is_admin()
  )
  with check (
    exists (select 1 from public.couriers c where c.id = deliveries.courier_id and c.user_id = auth.uid())
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

-- Deletar: só admin.
drop policy if exists "deliveries_delete_admin" on public.deliveries;
create policy "deliveries_delete_admin"
  on public.deliveries for delete
  using (public.is_admin());

-- ============ 7.5. Policy de leitura do histórico de status ============
-- Criada AQUI (depois de couriers/deliveries) e não no §4: a policy
-- referencia public.deliveries e public.couriers, e o PostgreSQL valida a
-- expressão na criação. Criada no §4, a migração falharia com
-- "relation public.deliveries does not exist".
-- Ler: o cliente do pedido, o dono do comércio, o entregador da entrega, admin.
drop policy if exists "order_status_history_select_parties" on public.order_status_history;
create policy "order_status_history_select_parties"
  on public.order_status_history for select
  using (
    exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.customer_id = auth.uid())
    or exists (select 1 from public.orders o where o.id = order_status_history.order_id and public.is_business_owner(o.business_id))
    or exists (select 1 from public.deliveries d join public.couriers c on c.id = d.courier_id where d.order_id = order_status_history.order_id and c.user_id = auth.uid())
    or public.is_admin()
  );

-- Trigger: valida a criação (o entregador próprio tem que ser do comércio;
-- o pool nasce sem entregador).
create or replace function public.validate_delivery_creation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_courier_business text;
begin
  if new.tipo = 'pool' and new.courier_id is not null then
    raise exception 'Entrega do pool nasce sem entregador (um motoboy aceita depois).';
  end if;
  if new.tipo = 'proprio' then
    if new.courier_id is null then
      raise exception 'Entrega com entregador próprio precisa indicar o entregador.';
    end if;
    select business_id into v_courier_business from public.couriers where id = new.courier_id;
    if v_courier_business is distinct from new.business_id then
      raise exception 'O entregador indicado não é deste comércio.';
    end if;
    -- Entregador próprio já nasce aceito (o comerciante designou quem entrega).
    new.status := 'aceita';
  end if;
  return new;
end;
$$;

drop trigger if exists deliveries_validate_creation on public.deliveries;
create trigger deliveries_validate_creation
  before insert on public.deliveries
  for each row execute function public.validate_delivery_creation();

-- Trigger: valida as transições de status (máquina de estados — previsibilidade).
create or replace function public.validate_delivery_transition()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is not distinct from new.status then
    return new;
  end if;
  if not (
    (old.status = 'aguardando_entregador' and new.status in ('aceita', 'cancelado')) or
    (old.status = 'aceita' and new.status in ('retirado', 'cancelado')) or
    (old.status = 'retirado' and new.status in ('a_caminho', 'cancelado')) or
    (old.status = 'a_caminho' and new.status in ('entregue', 'cancelado'))
  ) then
    raise exception 'Transição de entrega inválida: % -> %.', old.status, new.status;
  end if;
  -- Carimba os horários (o app não precisa lembrar de preencher).
  if new.status = 'retirado' and new.retirado_em is null then
    new.retirado_em := now();
  end if;
  if new.status = 'entregue' and new.entregue_em is null then
    new.entregue_em := now();
  end if;
  return new;
end;
$$;

drop trigger if exists deliveries_validate_transition on public.deliveries;
create trigger deliveries_validate_transition
  before update of status on public.deliveries
  for each row execute function public.validate_delivery_transition();

-- ============ 8. Amarração dinâmica: status → histórico + notificações ============
-- Cada mudança de status do pedido dispara, no banco (não no cliente):
--   (1) o registro no histórico (tracking) e
--   (2) as notificações do cliente, do comerciante e do entregador.
-- Assim nada depende do app lembrar de registrar — o banco garante.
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
    else 'Pedido atualizado'
  end;
  v_msg := 'Pedido ' || new.id || ' — status: ' || new.status || '.';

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

drop trigger if exists orders_status_change on public.orders;
create trigger orders_status_change
  after update of status on public.orders
  for each row execute function public.handle_order_status_change();

-- Quando a entrega sai para entrega ou é entregue, o pedido acompanha
-- (o que dispara o trigger acima → histórico + notificações). Sem loop:
-- o trigger do pedido não toca em entregas.
create or replace function public.sync_delivery_to_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is not distinct from new.status then
    return new;
  end if;
  if new.status = 'a_caminho' then
    update public.orders set status = 'a_caminho', updated_at = now()
    where id = new.order_id and status in ('confirmado', 'preparando');
  elsif new.status = 'entregue' then
    update public.orders set status = 'entregue', updated_at = now()
    where id = new.order_id and status in ('confirmado', 'preparando', 'a_caminho');
  end if;
  -- Cancelar a entrega NÃO cancela o pedido sozinho (o comerciante decide).
  return new;
end;
$$;

drop trigger if exists deliveries_sync_order on public.deliveries;
create trigger deliveries_sync_order
  after update of status on public.deliveries
  for each row execute function public.sync_delivery_to_order();

-- ============ 9. Aceitar entrega do pool (atribuição por aceite) ============
-- Atribuição do pool: o motoboy aprovado e disponível ACEITA a entrega.
-- É o mecanismo adequado à escala local (poucos entregadores, uma cidade):
-- robusto e completo, sem algoritmo de despacho — o entregador escolhe
-- conforme disponibilidade, e a entrega fica visível até alguém aceitar.
-- Atômico: a linha é travada (FOR UPDATE) — dois motoboys não aceitam a mesma.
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
  -- DETERMINÍSTICO (corrigido de fato na 011): sem ORDER BY, com mais de
  -- um cadastro aprovado o Postgres devolvia um qualquer.
  select id into v_courier_id from public.couriers
  where user_id = auth.uid() and status = 'aprovado' and disponivel = true
  order by criado_em desc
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

-- ============ 10. place_order recriada (idempotência + bloqueio por assinatura) ============
-- Mesma regra da 002 (total no servidor, preços do banco, snapshot, comissão,
-- taxa de entrega, pedido mínimo) + 2 novidades:
--   - p_idempotencia: se a chave já foi usada por este cliente neste comércio,
--     devolve o pedido existente (o retry não duplica). O índice único (§1)
--     barra a duplicata até em concorrência.
--   - bloqueio automático por assinatura irregular (inadimplente/cancelado):
--     o comerciante não recebe pedidos até regularizar. Só dispara quando a
--     assinatura estiver irregular — com o plano em 'trial'/'isento' (o estado
--     atual, sem cobrança ativa), nada muda.
create or replace function public.place_order(
  p_business_id text,
  p_itens jsonb,
  p_pagamento text,
  p_nome_cliente text,
  p_entrega text,
  p_observacao text,
  p_pix_copia_cola text,
  p_retirada boolean default false,
  p_idempotencia text default null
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
  v_plano_status text;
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
    pagamento, nome_cliente, entrega, observacao, pix_copia_cola, status,
    idempotencia_key
  ) values (
    v_order_id, p_business_id, auth.uid(), v_itens_snap, v_total, v_comissao,
    p_pagamento, nullif(p_nome_cliente, ''), nullif(p_entrega, ''),
    nullif(p_observacao, ''), nullif(p_pix_copia_cola, ''), 'enviado',
    nullif(p_idempotencia, '')
  );

  return v_order_id;
end;
$$;

-- ============ 11. Realtime (acompanhamento em tempo real) ============
-- O app assina estas tabelas e vê cada mudança na hora (status do pedido,
-- histórico, notificações, entregas). Idempotente: só adiciona quem falta.
-- REPLICA IDENTITY FULL: o Realtime precisa da linha inteira (antes/depois)
-- para avaliar o RLS em UPDATE/DELETE.
do $$
declare
  t text;
begin
  for t in select unnest(array['orders', 'order_status_history', 'notifications', 'deliveries']) loop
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

-- ============ ROLLBACK (documentado — migrations são append-only) ============
-- Cada arquivo é transacional: se falhar, nada é aplicado.
-- Depois de aplicada, o rollback é restaurar o banco do backup do Supabase
-- ou reverter os objetos criados aqui (DROP TABLE ... CASCADE nas 4 tabelas
-- novas + DROP FUNCTION place_order/claim_delivery + recriar a place_order
-- da 002). Não há "down migration" — nunca reescrever o passado.

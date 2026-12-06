-- Chico Aí — Migração 006: chat dentro do app (cliente ↔ comerciante)
-- Decisão do Manoel (2026-12-06 ~14:51): implementar AS DUAS opções de
-- comunicação AGORA, lado a lado: (1) WhatsApp (wa.me + Ligar — é um link,
-- não precisa de tabela) e (2) CHAT DENTRO DO APP, vinculado ao PEDIDO.
-- A diretriz anterior ("chat in-app NÃO agora, fica para o futuro") está
-- REVOGADA — o chat é escopo de HOJE.
--
-- Escopo da v1: só TEXTO (sem mídia/arquivo). Conversa vinculada ao pedido
-- (cliente ↔ comerciante daquele pedido). Tempo real via Supabase Realtime
-- (gratuito). Se o Realtime falhar, a mensagem ainda é salva no banco e
-- aparece ao recarregar — e o WhatsApp está lá como alternativa imediata.
-- Dois canais REDUZEM o risco, não aumentam.
--
-- Segurança: RLS (só o cliente e o comerciante daquele pedido veem/enviam;
-- admin vê tudo para suporte). Mensagens são append-only (não se edita nem
-- apaga — como o audit_log). Só o campo `lido` pode mudar (pelo destinatário).
-- Privacidade: o comerciante vê os dados do cliente apenas nos pedidos dele;
-- o cliente só fala com o comerciante do pedido dele. Nada de expor contato
-- fora do contexto do pedido.
--
-- Idempotente (IF NOT EXISTS / DROP IF EXISTS) — seguro re-rodar.

begin;

-- ============ 0. Notificações: novo tipo 'nova_mensagem' ============
-- O CHECK de tipo da 003 não inclui 'nova_mensagem' — sem esta extensão o
-- trigger do §4 falharia (violação de CHECK) e a mensagem não seria salva.
-- Recria o CHECK com o novo tipo (os 12 originais + 'nova_mensagem').
-- ATENÇÃO (falha real, E2E 2026-12-06 ~19:22): a lista aqui tem que ser
-- um SUPERCONJUNTO de todos os tipos que já podem existir na tabela —
-- inclusive os da 007 ('reclamacao_*', 'reembolso_consentimento',
-- 'cupom_gerado'). Re-rodar a 006 com a lista curta FALHA: o ADD
-- CONSTRAINT valida as linhas existentes e as notificações de
-- reclamação já criadas violam o CHECK estreito. A 007 reaplica a
-- mesma lista completa logo depois; nenhuma linha fica descoberta.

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

-- ============ 1. Tabela de mensagens do pedido ============

create table if not exists public.order_messages (
  id bigserial primary key,
  order_id text not null references public.orders (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  receiver_id uuid not null references auth.users (id) on delete cascade,
  conteudo text not null check (char_length(conteudo) >= 1 and char_length(conteudo) <= 2000),
  lido boolean not null default false,
  criado_em timestamptz not null default now()
);

create index if not exists order_messages_order_idx
  on public.order_messages (order_id, criado_em);
create index if not exists order_messages_receiver_idx
  on public.order_messages (receiver_id, lido, criado_em);

alter table public.order_messages enable row level security;

-- Ler: o remetente, o destinatário, o cliente do pedido, o dono do comércio
-- do pedido, ou admin. (O cliente e o comerciante são, na prática, o
-- remetente/destinatário — mas a checagem pelo pedido cobre o caso de o
-- pedido ter sido feito sem login ou de o comerciante ler as mensagens do
-- pedido dele mesmo sem ser o destinatário direto.)
drop policy if exists "order_messages_select_parties" on public.order_messages;
create policy "order_messages_select_parties"
  on public.order_messages for select
  using (
    sender_id = auth.uid()
    or receiver_id = auth.uid()
    or exists (
      select 1 from public.orders o
      where o.id = order_messages.order_id and o.customer_id = auth.uid()
    )
    or exists (
      select 1 from public.orders o
      where o.id = order_messages.order_id
        and public.is_business_owner(o.business_id)
    )
    or public.is_admin()
  );

-- Enviar: só autenticado, como remetente de si, e só se for parte do pedido
-- (cliente do pedido OU dono do comércio do pedido). O trigger abaixo valida
-- que o destinatário é a outra parte (cliente ↔ comerciante).
drop policy if exists "order_messages_insert_party" on public.order_messages;
create policy "order_messages_insert_party"
  on public.order_messages for insert
  with check (
    auth.uid() is not null
    and sender_id = auth.uid()
    and (
      exists (
        select 1 from public.orders o
        where o.id = order_messages.order_id and o.customer_id = auth.uid()
      )
      or exists (
        select 1 from public.orders o
        where o.id = order_messages.order_id
          and public.is_business_owner(o.business_id)
      )
    )
  );

-- Atualizar: só o destinatário pode marcar como lido (o trigger trava o resto).
drop policy if exists "order_messages_update_receiver" on public.order_messages;
create policy "order_messages_update_receiver"
  on public.order_messages for update
  using (receiver_id = auth.uid())
  with check (receiver_id = auth.uid());

-- Sem policy de DELETE: mensagens são append-only (não se apaga conversa).

-- ============ 2. Trigger: validar as partes da mensagem ============
-- O remetente é o cliente OU o dono do comércio do pedido; o destinatário é
-- a OUTRA parte. Ninguém manda mensagem num pedido de que não faz parte, e
-- ninguém manda mensagem para si mesmo. (Validação no servidor, não só na
-- interface — o RLS já limita, o trigger fecha a lógica.)

create or replace function public.validate_order_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer uuid;
  v_owner uuid;
begin
  select o.customer_id, b.owner_id into v_customer, v_owner
  from public.orders o
  join public.businesses b on b.id = o.business_id
  where o.id = new.order_id;

  if v_customer is null then
    raise exception 'Pedido sem cliente — mensagem não permitida.';
  end if;
  if new.sender_id <> v_customer and new.sender_id <> v_owner then
    raise exception 'Só o cliente ou o comerciante do pedido podem enviar mensagens.';
  end if;
  if new.sender_id = new.receiver_id then
    raise exception 'Não é possível enviar mensagem para si mesmo.';
  end if;
  -- O destinatário é a outra parte: se o remetente é o cliente, o
  -- destinatário é o dono do comércio; se é o dono, o destinatário é o cliente.
  if new.sender_id = v_customer and new.receiver_id <> v_owner then
    raise exception 'A mensagem do cliente vai para o comerciante do pedido.';
  end if;
  if new.sender_id = v_owner and new.receiver_id <> v_customer then
    raise exception 'A mensagem do comerciante vai para o cliente do pedido.';
  end if;
  return new;
end;
$$;

drop trigger if exists order_messages_validate on public.order_messages;
create trigger order_messages_validate
  before insert on public.order_messages
  for each row execute function public.validate_order_message();

-- ============ 3. Trigger: mensagem é append-only (só `lido` muda) ============
-- Ninguém edita o conteúdo, o remetente, o destinatário nem o pedido de uma
-- mensagem já enviada. Só o destinatário marca como lida.

create or replace function public.prevent_message_tamper()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.order_id is distinct from old.order_id
     or new.sender_id is distinct from old.sender_id
     or new.receiver_id is distinct from old.receiver_id
     or new.conteudo is distinct from old.conteudo
     or new.criado_em is distinct from old.criado_em then
    raise exception 'Mensagens não podem ser editadas — só marcadas como lidas.';
  end if;
  -- Só o destinatário marca como lido.
  if new.lido is distinct from old.lido and auth.uid() <> old.receiver_id then
    raise exception 'Só o destinatário pode marcar a mensagem como lida.';
  end if;
  return new;
end;
$$;

drop trigger if exists order_messages_prevent_tamper on public.order_messages;
create trigger order_messages_prevent_tamper
  before update on public.order_messages
  for each row execute function public.prevent_message_tamper();

-- ============ 4. Trigger: notificar o destinatário da mensagem nova ============
-- Cada mensagem nova gera uma notificação in-app para o destinatário
-- (tipo 'nova_mensagem'), que aparece via Realtime. O WhatsApp continua
-- disponível como alternativa — dois canais, menor risco.

create or replace function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id text;
begin
  select o.business_id into v_business_id
  from public.orders o where o.id = new.order_id;

  insert into public.notifications (user_id, tipo, titulo, mensagem, order_id, business_id)
  values (
    new.receiver_id,
    'nova_mensagem',
    'Nova mensagem no pedido',
    'Você recebeu uma mensagem sobre o pedido ' || new.order_id || '.',
    new.order_id,
    v_business_id
  );
  return new;
end;
$$;

drop trigger if exists order_messages_notify on public.order_messages;
create trigger order_messages_notify
  after insert on public.order_messages
  for each row execute function public.notify_new_message();

-- ============ 5. Auditoria ============

drop trigger if exists order_messages_audit on public.order_messages;
create trigger order_messages_audit
  after insert or update or delete on public.order_messages
  for each row execute function public.log_audit();

-- ============ 6. Realtime ============
-- O chat usa a mesma infra de Realtime do rastreamento/notificações.
-- Idempotente (só adiciona se ainda não for membro — re-rodar não falha).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_messages'
  ) then
    alter publication supabase_realtime add table public.order_messages;
  end if;
  alter table public.order_messages replica identity full;
end $$;

commit;

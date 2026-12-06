-- ============ Migração 004 — assinatura, produtos/serviços, agendamentos, ajuda/suporte ============
-- Chico Aí — plataforma de TODOS os comércios de Francisco Dumont/MG
-- (não só alimentação: barbearias, mercados, farmácias, serviços, varejo...).
-- Esta migração:
--  1. CORREÇÃO CRÍTICA (GRANTs): as migrations 001–003 criaram as tabelas e
--     o RLS, mas NÃO concederam privilégios aos papéis anon/authenticated.
--     Sem o GRANT, o PostgREST devolve 42501 "permission denied" mesmo com
--     a política permitindo (o RLS só é avaliado depois do privilégio).
--     Verificado ao vivo em 06/12/2026 (categories → 401/42501). Aqui os
--     GRANTs de TODAS as tabelas (001–004), no modelo do Supabase: o GRANT
--     abre a porta da tabela e o RLS decide QUEM vê/alterar QUAL linha.
--  2. Assinatura mensal (modelo DECIDIDO, 06/12/2026): R$ 29/mês, cobrança
--     automática e recorrente (Mercado Pago Assinaturas). O comerciante
--     autoriza uma vez; o valor é debitado todo mês; se falhar, o acesso é
--     suspenso automaticamente (place_order já bloqueia inadimplente/
--     cancelado — ver 003). A cobrança em si vive nas Edge Functions
--     create-mp-subscription + mp-subscription-webhook (o token do MP da
--     Armadaine é segredo a configurar — ver supabase/README.md §8).
--  3. Catálogo completo (produtos E serviços): o produto/serviço tem tipo,
--     categoria, foto, descrição, preço, disponibilidade; o serviço tem
--     duração e como é consumido (no local / a domicílio / ambos).
--  4. Agendamentos (serviços): o "pedido" de um serviço é um horário marcado
--     (barbearia, salão, clínica...), com status próprio e vínculo ao pedido
--     quando pago no app.
--  5. Ajuda e suporte: FAQ (artigos de ajuda) + canal de suporte (tickets).
--     O suporte hoje é o Manoel (com a Pôti). A arquitetura já deixa o
--     caminho aberto para um time de agentes de IA no futuro (o ticket tem
--     `atendido_por` e `agente_id`).
--  6. Categorias gerais e extensíveis (mais 10 — total 20) para todos os
--     comércios da cidade. Novas categorias entram por INSERT (admin).
-- Rodar DEPOIS da 003. Idempotente. RLS em TODAS as tabelas novas.
-- Qualidade total (robusto, completo, elegante, moderno, bem estruturado).

begin;

-- ============ 1. GRANTs — correção crítica (o app não lia NADA sem isto) ============
-- O GRANT é a porta da tabela; o RLS é quem decide a linha. Sem GRANT, o
-- PostgREST devolve 42501 mesmo com a política permitindo. Padrão Supabase:
--   anon → SELECT só nas tabelas de leitura pública;
--   authenticated → DML em todas as tabelas do app (o RLS restringe a linha).
-- (O RLS continua sendo o enforçador: sem política, o acesso é negado.)
grant usage on schema public to anon, authenticated;

-- Leitura pública (anon): catálogo, eventos, config e ajuda.
grant select on public.categories to anon;
grant select on public.businesses to anon;
grant select on public.products to anon;
grant select on public.offers to anon;
grant select on public.events to anon;
grant select on public.app_config to anon;
-- (O GRANT de help_articles está no §7 — a tabela é criada no §5; o GRANT
-- exige que a tabela já exista. Criar o GRANT aqui, antes da tabela,
-- quebraria a migração com "relation public.help_articles does not exist".)

-- Autenticado: DML em todas as tabelas do app (o RLS restringe por linha).
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.app_config to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.businesses to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, insert, update, delete on public.offers to authenticated;
grant select, insert, update, delete on public.favorites to authenticated;
grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant select, insert, update, delete on public.registrations to authenticated;
grant select, insert, update, delete on public.audit_log to authenticated;
grant select, insert, update, delete on public.order_status_history to authenticated;
grant select, insert, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.couriers to authenticated;
grant select, insert, update, delete on public.deliveries to authenticated;
-- (Os GRANTs de appointments, help_articles, support_tickets e
-- subscription_events estão no §7 — essas tabelas são criadas nos §§3–5; o
-- GRANT exige que a tabela já exista.)

-- Sequences (ids bigserial): quem insere precisa de USAGE na sequence.
grant usage, select on all sequences in schema public to anon, authenticated;

-- Funções RPC (SECURITY DEFINER — rodam como postgres; o GRANT é a porta).
grant execute on function public.place_order(text, jsonb, text, text, text, text, text, boolean, text) to authenticated;
grant execute on function public.claim_delivery(text) to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
grant execute on function public.increment_business_counter(text, text) to anon, authenticated;

-- ============ 2. Catálogo: produtos E serviços ============
-- O catálogo é o coração do app: sem produto/serviço cadastrado não há pedido.
--   tipo: 'produto' (físico, com entrega/retirada) ou 'servico' (consumido
--     no local ou a domicílio, com horário marcado — ver agendamentos).
--   categoria: agrupamento dentro do catálogo do comércio (ex.: 'Lanches',
--     'Bebidas', 'Cabelo', 'Barba') — texto livre, o comerciante define.
--   duracao_min: duração do serviço em minutos (só para serviços).
--   consumo: como o serviço é consumido — 'no_local' (no comércio),
--     'a_domicilio' (na casa do cliente) ou 'ambos'. Produto não usa.
alter table public.products
  add column if not exists tipo text not null default 'produto'
    check (tipo in ('produto', 'servico')),
  add column if not exists categoria text,
  add column if not exists duracao_min integer
    check (duracao_min is null or duracao_min > 0),
  add column if not exists consumo text
    check (consumo is null or consumo in ('no_local', 'a_domicilio', 'ambos'));

create index if not exists products_tipo_idx on public.products (business_id, tipo);
create index if not exists products_categoria_idx on public.products (business_id, categoria);

-- ============ 3. Categorias gerais e extensíveis (todos os comércios) ============
-- As 10 base (002) já eram gerais (barbearia e serviços já estavam lá).
-- Mais 10 para cobrir os comércios da cidade. Novas categorias entram por
-- INSERT (admin) — a tabela é a fonte da verdade, não o código.
insert into public.categories (id, nome, icone, ordem) values
  ('acougue_hortifruti', 'Açougues & Hortifruti', 'leaf', 11),
  ('pet_shop', 'Pet Shops & Veterinária', 'paw', 12),
  ('papelaria_livraria', 'Papelarias & Livrarias', 'book', 13),
  ('roupas_calcados', 'Roupas & Calçados', 'shirt', 14),
  ('eletronicos_informatica', 'Eletrônicos & Informática', 'chip', 15),
  ('floricultura_presentes', 'Floriculturas & Presentes', 'flower', 16),
  ('construcao_ferragens', 'Construção & Ferragens', 'hammer', 17),
  ('saude_clinicas', 'Saúde & Clínicas', 'heart', 18),
  ('educacao_cursos', 'Educação & Cursos', 'graduation', 19),
  ('veiculos_autopecas', 'Veículos & Autopeças', 'car', 20)
on conflict (id) do nothing;

-- ============ 4. Agendamentos (o "pedido" de um serviço) ============
-- Um serviço não é entregue — é consumido num horário marcado. O agendamento
-- é o pedido do serviço: cliente + comércio + serviço + data/hora + status.
--   status: agendado → confirmado → concluido (ou cancelado / falta).
--   order_id: quando o serviço é pago no app, o pedido correspondente
--     (o pagamento vai direto ao comerciante, como no produto).
create table if not exists public.appointments (
  id text primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references auth.users (id) on delete cascade,
  service_id text not null references public.products (id) on delete restrict,
  data_hora timestamptz not null,
  status text not null default 'agendado'
    check (status in ('agendado', 'confirmado', 'concluido', 'cancelado', 'falta')),
  observacao text,
  order_id text references public.orders (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists appointments_business_idx on public.appointments (business_id, data_hora);
create index if not exists appointments_customer_idx on public.appointments (customer_id, data_hora);

alter table public.appointments enable row level security;

-- Ler: o cliente, o comerciante, admin.
drop policy if exists "appointments_select_parties" on public.appointments;
create policy "appointments_select_parties"
  on public.appointments for select
  using (
    customer_id = auth.uid()
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

-- Criar: o cliente, para si, com horário futuro (validado pelo trigger).
drop policy if exists "appointments_insert_own" on public.appointments;
create policy "appointments_insert_own"
  on public.appointments for insert
  with check (auth.uid() is not null and customer_id = auth.uid());

-- Atualizar: o cliente (cancelar o seu), o comerciante (confirmar/concluir),
-- admin. As transições são travadas pelo trigger.
drop policy if exists "appointments_update_parties" on public.appointments;
create policy "appointments_update_parties"
  on public.appointments for update
  using (
    customer_id = auth.uid()
    or public.is_business_owner(business_id)
    or public.is_admin()
  )
  with check (
    customer_id = auth.uid()
    or public.is_business_owner(business_id)
    or public.is_admin()
  );

-- Deletar: só admin.
drop policy if exists "appointments_delete_admin" on public.appointments;
create policy "appointments_delete_admin"
  on public.appointments for delete
  using (public.is_admin());

-- Trigger: o serviço tem que ser um SERVIÇO do comércio e o horário, futuro.
create or replace function public.validate_appointment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tipo text;
  v_biz text;
begin
  select tipo, business_id into v_tipo, v_biz from public.products where id = new.service_id;
  if v_tipo is null then
    raise exception 'Serviço não encontrado.';
  end if;
  if v_tipo <> 'servico' then
    raise exception 'Agendamento só vale para serviços (este item é um produto).';
  end if;
  if v_biz is distinct from new.business_id then
    raise exception 'O serviço não é deste comércio.';
  end if;
  if new.data_hora <= now() then
    raise exception 'O horário do agendamento precisa ser no futuro.';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_validate on public.appointments;
create trigger appointments_validate
  before insert on public.appointments
  for each row execute function public.validate_appointment();

-- Trigger: máquina de estados do agendamento (previsibilidade).
create or replace function public.validate_appointment_transition()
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
    (old.status = 'agendado' and new.status in ('confirmado', 'cancelado')) or
    (old.status = 'confirmado' and new.status in ('concluido', 'cancelado', 'falta'))
  ) then
    raise exception 'Transição de agendamento inválida: % -> %.', old.status, new.status;
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_validate_transition on public.appointments;
create trigger appointments_validate_transition
  before update of status on public.appointments
  for each row execute function public.validate_appointment_transition();

-- ============ 5. Assinatura mensal (modelo DECIDIDO — R$ 29/mês) ============
-- O comerciante autoriza UMA VEZ (cartão ou Pix Automático, no Mercado Pago)
-- e o valor é debitado automaticamente todo mês. Se o pagamento falhar, o
-- acesso é suspenso automaticamente (place_order bloqueia inadimplente/
-- cancelado — 003). O comerciante pode cancelar quando quiser.
--   mp_preapproval_id: a assinatura no Mercado Pago (preapproval) — 1 por
--     comércio (um comércio, uma assinatura).
--   assinatura_ultimo_pagamento: quando o último pagamento foi confirmado.
--   assinatura_proxima_cobranca: a próxima data de cobrança (para avisar).
--   plano_status / plano_ate (já existiam): o STATUS da assinatura
--     (trial/ativo/inadimplente/isento/cancelado) e o VENCIMENTO.
--   O valor (R$ 29/mês = 2900 centavos) vive no app_config (monetizacao),
--     para ajustar sem tocar no código. O plano do MP (preapproval_plan) é
--     criado uma vez pela Edge Function e o id fica no app_config.
alter table public.businesses
  add column if not exists mp_preapproval_id text unique,
  add column if not exists assinatura_ultimo_pagamento timestamptz,
  add column if not exists assinatura_proxima_cobranca date;

-- Eventos da assinatura (append-only): cada notificação do Mercado Pago
-- (assinatura criada, pagamento aprovado/recusado, cancelamento) fica
-- registrada aqui — é a trilha de auditoria da cobrança.
create table if not exists public.subscription_events (
  id bigserial primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  tipo_evento text not null,
  mp_preapproval_id text,
  mp_payment_id text,
  status text,
  detalhe text,
  criado_em timestamptz not null default now()
);

create index if not exists subscription_events_business_idx
  on public.subscription_events (business_id, criado_em desc);

alter table public.subscription_events enable row level security;

-- Ler: o comerciante (a sua assinatura) e o admin.
drop policy if exists "subscription_events_select_owner_or_admin" on public.subscription_events;
create policy "subscription_events_select_owner_or_admin"
  on public.subscription_events for select
  using (public.is_business_owner(business_id) or public.is_admin());

-- Sem policy de INSERT/UPDATE/DELETE para cliente: só o webhook escreve
-- (função SECURITY DEFINER). Append-only por desenho.

-- O modelo de monetização agora é a assinatura mensal (não mais 'a_definir').
-- Valor: R$ 29/mês (2900 centavos) — ajustável no app_config, sem código.
update public.app_config
set value = jsonb_build_object(
  'tipo', 'assinatura_mensal',
  'valor_mensal_centavos', 2900,
  'comissao_percentual', 0,
  'pix_admin', coalesce((value ->> 'pix_admin')::text, null),
  'mp_preapproval_plan_id', null
)
where key = 'monetizacao';

-- ============ 6. Ajuda e suporte ============
-- help_articles: a central de ajuda / FAQ (conteúdo do app, editável pelo
--   admin). Leitura pública — quem usa o app tira a dúvida sozinho.
-- support_tickets: o canal de suporte (o usuário abre um ticket; o Manoel
--   responde — com a ajuda da Pôti). O ticket já nasce preparado para o
--   futuro: `atendido_por` ('humano' hoje, 'agente_ia' quando houver um
--   time de agentes) e `agente_id` (o agente que atendeu, quando houver).
--   Não construir o time de agentes agora — só deixar o caminho aberto.
create table if not exists public.help_articles (
  id text primary key,
  slug text not null unique,
  titulo text not null check (char_length(titulo) >= 2 and char_length(titulo) <= 120),
  conteudo text not null check (char_length(conteudo) >= 10),
  categoria text not null default 'geral',
  ordem integer not null default 99,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.help_articles enable row level security;

-- Ler: todos (só os ativos para o público; admin vê todos).
drop policy if exists "help_articles_select_public" on public.help_articles;
create policy "help_articles_select_public"
  on public.help_articles for select
  using (ativo = true or public.is_admin());

-- Escrever: só admin.
drop policy if exists "help_articles_write_admin" on public.help_articles;
create policy "help_articles_write_admin"
  on public.help_articles for insert
  with check (public.is_admin());
drop policy if exists "help_articles_update_admin" on public.help_articles;
create policy "help_articles_update_admin"
  on public.help_articles for update
  using (public.is_admin())
  with check (public.is_admin());
drop policy if exists "help_articles_delete_admin" on public.help_articles;
create policy "help_articles_delete_admin"
  on public.help_articles for delete
  using (public.is_admin());

-- Artigos iniciais (conteúdo fiel ao comportamento real do app; o admin
-- pode editar no painel). Idempotente (ON CONFLICT no slug).
insert into public.help_articles (id, slug, titulo, conteudo, categoria, ordem) values
  ('HA-COMO-PEDIR', 'como-pedir',
   'Como fazer um pedido',
   'Escolha um comércio, monte o seu pedido no catálogo e confirme. Você precisa de uma conta (é só criar, com e-mail e senha) e informar o endereço de entrega ou escolher retirar no local. Depois de confirmar, acompanhe o status do pedido em tempo real na tela de pedidos.',
   'pedidos', 1),
  ('HA-COMO-PAGAR', 'como-pagar',
   'Como pagar (Pix, cartão ou na entrega)',
   'O pagamento vai direto ao comerciante. Você pode pagar por Pix (o app mostra o QR Code e o código copia e cola do comerciante), com cartão online (quando o comércio aceita), ou na entrega (dinheiro ou cartão na hora). Nenhum dado do seu cartão fica guardado no app.',
   'pagamentos', 2),
  ('HA-ENTREGA-RETIRADA', 'entrega-retirada',
   'Entrega ou retirada: como funciona',
   'Cada comércio informa se entrega e se aceita retirada no local, além da taxa de entrega e do pedido mínimo. Na entrega, um entregador do comércio ou um motoboy do app leva o seu pedido — e você acompanha o status em tempo real. Na retirada, você busca no endereço do comércio.',
   'pedidos', 3),
  ('HA-CADASTRAR-COMERCIO', 'cadastrar-comercio',
   'Como cadastrar o meu comércio',
   'Crie a sua conta, cadastre o seu comércio (nome, categoria, contato, Pix, horários) e aguarde a aprovação. Depois de aprovado, cadastre os seus produtos e serviços com foto, descrição e preço — e comece a receber pedidos. A assinatura é de R$ 29 por mês, com 30 dias grátis no início.',
   'comerciantes', 4),
  ('HA-ASSINATURA', 'assinatura-comerciante',
   'Assinatura do comerciante (R$ 29 por mês)',
   'A assinatura do comerciante é mensal, de R$ 29, com cobrança automática (você autoriza uma vez, no Mercado Pago, e o valor é debitado todo mês). Se o pagamento falhar, o recebimento de pedidos é suspenso automaticamente até você regularizar. Você pode cancelar quando quiser.',
   'comerciantes', 5)
on conflict (slug) do nothing;

create table if not exists public.support_tickets (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  business_id text references public.businesses (id) on delete set null,
  assunto text not null check (char_length(assunto) >= 2 and char_length(assunto) <= 120),
  mensagem text not null check (char_length(mensagem) >= 2),
  canal text not null default 'app'
    check (canal in ('app', 'whatsapp', 'email')),
  status text not null default 'aberto'
    check (status in ('aberto', 'em_atendimento', 'resolvido', 'fechado')),
  atendido_por text not null default 'humano'
    check (atendido_por in ('humano', 'agente_ia')),
  agente_id text,
  resposta text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  resolvido_em timestamptz
);

create index if not exists support_tickets_user_idx on public.support_tickets (user_id, criado_em desc);
create index if not exists support_tickets_status_idx on public.support_tickets (status, criado_em desc);

alter table public.support_tickets enable row level security;

-- Ler: o próprio usuário (os seus tickets) e o admin (todos).
drop policy if exists "support_tickets_select_own_or_admin" on public.support_tickets;
create policy "support_tickets_select_own_or_admin"
  on public.support_tickets for select
  using (user_id = auth.uid() or public.is_admin());

-- Criar: autenticado, como dono de si, nascendo 'aberto' e atendido por
-- humano (o time de agentes de IA é futuro — o campo já existe).
drop policy if exists "support_tickets_insert_own" on public.support_tickets;
create policy "support_tickets_insert_own"
  on public.support_tickets for insert
  with check (
    auth.uid() is not null
    and user_id = auth.uid()
    and status = 'aberto'
    and atendido_por = 'humano'
  );

-- Atualizar: só admin (responder, mudar status, atribuir a um agente).
drop policy if exists "support_tickets_update_admin" on public.support_tickets;
create policy "support_tickets_update_admin"
  on public.support_tickets for update
  using (public.is_admin())
  with check (public.is_admin());

-- Deletar: só admin.
drop policy if exists "support_tickets_delete_admin" on public.support_tickets;
create policy "support_tickets_delete_admin"
  on public.support_tickets for delete
  using (public.is_admin());

-- ============ 7. Realtime (agendamentos + tickets) ============
-- O comerciante vê o agendamento novo na hora; o admin vê o ticket novo.
do $$
declare
  t text;
begin
  for t in select unnest(array['appointments', 'support_tickets']) loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
    execute format('alter table public.%I replica identity full', t);
  end loop;
end $$;

-- ============ 7. GRANTs das tabelas novas (depois da criação) ============
-- O GRANT exige que a tabela já exista — por isso os GRANTs de appointments,
-- help_articles, support_tickets e subscription_events ficam AQUI (depois
-- das tabelas serem criadas nos §§3–5), e não no §1 com os GRANTs das
-- tabelas 001–003.
grant select on public.help_articles to anon;
grant select, insert, update, delete on public.appointments to authenticated;
grant select, insert, update, delete on public.help_articles to authenticated;
grant select, insert, update, delete on public.support_tickets to authenticated;
grant select, insert, update, delete on public.subscription_events to authenticated;

commit;

-- ============ ROLLBACK (documentado) ============
-- Transacional: falha no meio desfaz o arquivo inteiro.
-- Depois de aplicada, o rollback é restaurar o banco do backup do Supabase
-- ou reverter os objetos (DROP TABLE ... CASCADE nas tabelas novas +
-- DROP COLUMN nas colunas adicionadas + restaurar o app_config).

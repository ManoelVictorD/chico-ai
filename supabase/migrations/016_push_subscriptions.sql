-- ============ 016 — Assinaturas de push (Web Push, gratuito) ============
--
-- Push do Chico Aí: Web Push padrão (Push API + Notification API), gratuito,
-- sem FCM/APNs — funciona em Android e desktop (navegador com suporte a
-- Push API). iOS: só no PWA instalado, a partir do iOS 16.4; push NATIVO
-- (APNs) exige conta Apple Developer PAGA e NÃO está implementado.
--
-- COMO FUNCIONA: o aparelho do usuário gera uma assinatura (endpoint +
-- chaves p256dh/auth) e o app grava aqui (uma linha por aparelho). A Edge
-- Function send-push (supabase/functions/send-push) lê as assinaturas do
-- usuário e envia a notificação via Web Push (VAPID) quando um evento
-- acontece (novo pedido, mudança de status, mensagem, reclamação).
--
-- SEGURANÇA (LGPD): a assinatura é um identificador do aparelho — só o
-- dono vê as próprias assinaturas (RLS); o envio é feito pelo servidor
-- (service_role na Edge Function). O usuário pode desligar a qualquer
-- momento (o app apaga a linha — sem assinatura, sem push).
--
-- SEGREDOS (Edge Function — configurar no painel/Supabase secrets, NUNCA
-- no código): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY,
-- VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex.: mailto:contato@armadaine.online).
-- A chave pública VAPID também vive no app (src/lib/push.ts — é pública por
-- desenho; só a privada é segredo).
--
-- ROLLBACK: drop table public.push_subscriptions; (o app volta a depender
-- só da notificação in-app + som — nada quebra). Migrations append-only.
--
-- Aplicação: workflow "Migrar Supabase" ou SQL Editor do painel.
-- Idempotente (IF NOT EXISTS / DROP IF EXISTS) — re-rodar é seguro.

begin;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Endpoint do serviço de push do navegador (ex.: fcm.googleapis.com).
  -- Um aparelho = um endpoint (unique: re-subscrever atualiza, não duplica).
  endpoint text not null unique,
  -- Chaves de criptografia do Web Push (base64url, geradas pelo navegador).
  p256dh text not null,
  auth text not null,
  -- Para o usuário reconhecer o aparelho ("Chrome no Android", etc.).
  user_agent text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id, criado_em desc);

alter table public.push_subscriptions enable row level security;

-- Ler: só as próprias (o admin vê todas para suporte — nunca o conteúdo
-- da notificação, só a existência da assinatura).
drop policy if exists "push_subscriptions_select_own_or_admin" on public.push_subscriptions;
create policy "push_subscriptions_select_own_or_admin"
  on public.push_subscriptions for select
  using (user_id = auth.uid() or public.is_admin());

-- Criar/atualizar: só as próprias.
drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own"
  on public.push_subscriptions for insert
  with check (auth.uid() is not null and user_id = auth.uid());

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own"
  on public.push_subscriptions for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Apagar: só o dono (desligar o push) ou o admin.
drop policy if exists "push_subscriptions_delete_own_or_admin" on public.push_subscriptions;
create policy "push_subscriptions_delete_own_or_admin"
  on public.push_subscriptions for delete
  using (user_id = auth.uid() or public.is_admin());

grant select, insert, update, delete on public.push_subscriptions to authenticated;

commit;

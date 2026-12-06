-- ============ 018 — Sessões ativas (controle de sessão gratuito) ============
--
-- Alternativa GRATUITA aos controles de sessão do Supabase que só existem
-- no plano Pro ("time-box user sessions", "inactivity timeout" e "single
-- session per user" — o painel do projeto Free informa que só existem no
-- Pro). O que o app faz de graça (src/lib/session.ts):
--
--   1. TIMEOUT DE INATIVIDADE (30 min, no cliente): sem atividade o app
--      encerra a sessão com aviso — não precisa de tabela.
--   2. GESTÃO DE SESSÕES (esta tabela): cada aparelho/navegador registra
--      uma sessão (uma linha por session_key, guardada no localStorage).
--      O usuário vê as sessões ativas na tela da conta e pode "Encerrar
--      outras sessões" — a linha some e o outro aparelho sai sozinho
--      quando volta a ficar visível (o app verifica a linha e sai se ela
--      não existir mais).
--
-- COMO FUNCIONA: o app grava aqui no login (upsert por session_key) e
-- atualiza last_seen_at a cada 5 min (heartbeat). Na saída, a linha é
-- apagada. A revogação é só apagar a linha — o outro aparelho detecta
-- a ausência e sai (fail open: erro de rede ou tabela ausente NUNCA
-- derruba a sessão; só a ausência CONFIRMADA da linha revoga).
--
-- SEGURANÇA (LGPD): a sessão é um identificador do aparelho — só o dono
-- vê as próprias sessões (RLS); o admin vê todas para suporte. Nenhum
-- token é guardado aqui (só a chave da sessão + rótulo do aparelho).
-- Linhas velhas (sem heartbeat há 30+ dias) são inofensivas (pequenas)
-- e podem ser limpas manualmente; o refresh token do Auth expira sozinho.
--
-- O QUE CONTINUA EXIGINDO O PRO (limitação honesta): tempo máximo
-- absoluto de sessão (time-box) aplicado no SERVIDOR e revogação de
-- refresh tokens no servidor — o app não invalida o token de outro
-- aparelho diretamente; ele invalida a LINHA, e o outro aparelho sai
-- quando volta a ficar visível.
--
-- ROLLBACK: drop table public.user_sessions; (o app volta a depender só
-- do timeout de inatividade + login normal — nada quebra, pois tudo aqui
-- é fail open). Migrations append-only.
--
-- Aplicação: workflow "Migrar Supabase" ou SQL Editor do painel.
-- Idempotente (IF NOT EXISTS / DROP IF EXISTS) — re-rodar é seguro.

begin;

create table if not exists public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Chave da sessão (uma por navegador/aparelho — guardada no
  -- localStorage do aparelho; reentrar atualiza, não duplica).
  session_key text not null unique,
  -- Rótulo amigável do aparelho ("Chrome no Android") — para o usuário
  -- reconhecer a sessão na tela da conta.
  device_label text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists user_sessions_user_idx
  on public.user_sessions (user_id, last_seen_at desc);

alter table public.user_sessions enable row level security;

-- Ler: só as próprias (o admin vê todas para suporte).
drop policy if exists "user_sessions_select_own_or_admin" on public.user_sessions;
create policy "user_sessions_select_own_or_admin"
  on public.user_sessions for select
  using (user_id = auth.uid() or public.is_admin());

-- Criar/atualizar: só as próprias.
drop policy if exists "user_sessions_insert_own" on public.user_sessions;
create policy "user_sessions_insert_own"
  on public.user_sessions for insert
  with check (auth.uid() is not null and user_id = auth.uid());

drop policy if exists "user_sessions_update_own" on public.user_sessions;
create policy "user_sessions_update_own"
  on public.user_sessions for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Apagar: só o dono (sair / encerrar outras sessões) ou o admin.
drop policy if exists "user_sessions_delete_own_or_admin" on public.user_sessions;
create policy "user_sessions_delete_own_or_admin"
  on public.user_sessions for delete
  using (user_id = auth.uid() or public.is_admin());

grant select, insert, update, delete on public.user_sessions to authenticated;

commit;

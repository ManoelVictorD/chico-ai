-- ============ 019 — support_tickets: created_at (não só criado_em) ============
--
-- Nascida de EVIDÊNCIA (verificação visual 2026-12-06, tela #/ajuda):
-- a tela de ajuda mostra o erro vermelho permanente
--   "Falha ao listar seus tickets: column support_tickets.created_at
--    does not exist".
--
-- CAUSA RAIZ: a migration 004 criou `public.support_tickets` com os
-- nomes de timestamp em português (`criado_em`, `atualizado_em`,
-- `resolvido_em`), mas o código do app (`src/api/supabase-repo.ts`,
-- `listMySupportTickets` e `createSupportTicket`) lê a coluna em
-- inglês — `.order('created_at')` e `data.created_at`. Todas as
-- outras tabelas que o código ordena por `created_at` (orders,
-- complaints, coupons, couriers, deliveries, registrations, products,
-- businesses, profiles) TÊM a coluna; só `support_tickets` não tinha.
-- É o mesmo padrão da 012 (que corrigiu `created_at` x `criado_em`
-- no claim_delivery), só que do lado da tabela, não da função.
--
-- CORREÇÃO: adicionar `created_at` (timestamptz, NOT NULL, default
-- now()) e preencher as linhas existentes com o valor real de criação
-- (`criado_em` — as duas colunas nascem iguais no insert, pois ambas
-- têm default now()). Índice (user_id, created_at desc) espelhando o
-- índice existente em criado_em, para a listagem por usuário.
-- Idempotente (IF NOT EXISTS). RLS intacto (nenhuma política tocada).
--
-- ROLLBACK (documentado): restaurar o banco do backup do Supabase,
-- ou `alter table public.support_tickets drop column created_at;`
-- (o app volta a falhar na #/ajuda — só fazer junto com a reversão
-- do código para `criado_em`).

begin;

alter table public.support_tickets
  add column if not exists created_at timestamptz not null default now();

-- Linhas existentes: a criação real está em criado_em (a coluna
-- nasceu com now() no ADD; aqui ela passa a valer o criado_em).
update public.support_tickets
  set created_at = criado_em
  where criado_em is not null;

create index if not exists support_tickets_user_created_idx
  on public.support_tickets (user_id, created_at desc);

commit;

-- ============ Migração 014 — Rate limiting em nível de aplicação (B8) ============
-- Chico Aí — o rate limiting de PLATAFORMA nas Edge Functions é pago
-- (não existe no Free). A alternativa gratuita é o limitador apoiado no
-- BANCO, implementado aqui: uma tabela pequena de contagem por chave +
-- janela, e a função check_rate_limit() que as 5 Edge Functions chamam
-- (create-mp-preference, create-mp-subscription, mp-webhook,
-- mp-subscription-webhook, mp-refund).
--
-- COMO FUNCIONA: check_rate_limit(p_chave, p_limite, p_janela_segundos)
-- incrementa o contador da chave na janela atual (janela FIXA, não
-- deslizante — limitação honesta, documentada) e devolve true enquanto o
-- contador está dentro do limite, false quando excede. A limpeza de
-- janelas expiradas é oportunista (cada chamada apaga as janelas vencidas
-- — barato na escala de uma cidade). Chaves usadas:
--   pref:<user_id>            — create-mp-preference, 10/min
--   sub:<user_id>             — create-mp-subscription, 5/min
--   refund:<user_id>          — mp-refund, 5/min
--   webhook:mp:<ip>           — mp-webhook, 120/min por IP remetente
--   webhook:sub:<ip>          — mp-subscription-webhook, 120/min por IP
-- Quando excede, a função devolve 429 com Retry-After (a janela, em s).
--
-- FAIL-OPEN DOCUMENTADO: se o RPC falhar (ex.: migração ainda não
-- aplicada), a Edge Function PERMITE a chamada e registra o erro — o
-- JWT/HMAC continua sendo o portão, e bloquear todo checkout ou perder
-- um webhook legítimo do MP por uma falha do limitador seria pior.
-- O bloqueio progressivo de LOGIN continua sendo o do Supabase Auth
-- (plataforma — verificado: o E2E bateu no over_email_send_rate_limit
-- 429 em 06/12/2026).
--
-- SEGURANÇA: a tabela tem RLS habilitado e NENHUMA policy — anon e
-- authenticated não leem nem escrevem nela. Só a função SECURITY DEFINER
-- (e o service_role) toca a tabela. O GRANT de execução é para anon,
-- authenticated e service_role porque as Edge Functions chamam a RPC
-- com o client de service_role — e o webhook, sem JWT, precisa da RPC
-- acessível ao service_role.
--
-- ROLLBACK (documentado): drop table public.rate_limit_buckets cascade
-- (derruba a função junto) — as Edge Functions passam a operar em
-- fail-open permanente (o RPC falha e elas permitem). Para reverter de
-- fato, remover também as chamadas de checkRateLimit das funções.
--
-- Idempotente (IF NOT EXISTS / CREATE OR REPLACE) — seguro re-rodar.

begin;

create table if not exists public.rate_limit_buckets (
  chave text primary key,
  janela_inicio timestamptz not null default now(),
  contador integer not null default 0 check (contador >= 0),
  updated_at timestamptz not null default now()
);

alter table public.rate_limit_buckets enable row level security;
-- Sem policies de propósito: ninguém via REST toca nesta tabela.

create or replace function public.check_rate_limit(
  p_chave text,
  p_limite integer,
  p_janela_segundos integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_janela interval;
  v_contador integer;
begin
  if p_chave is null or p_chave = '' then
    raise exception 'Chave de rate limit inválida.';
  end if;
  if p_limite is null or p_limite < 1 then
    raise exception 'Limite de rate limit inválido.';
  end if;
  if p_janela_segundos is null or p_janela_segundos < 1 then
    raise exception 'Janela de rate limit inválida.';
  end if;
  v_janela := (p_janela_segundos || ' seconds')::interval;

  -- Limpeza oportunista de janelas expiradas (barato na escala da cidade).
  delete from public.rate_limit_buckets
  where janela_inicio < now() - v_janela;

  -- Incrementa (ou abre nova janela, se a anterior expirou) e devolve o
  -- contador — tudo numa só instrução atômica (sem condição de corrida
  -- entre ler e escrever).
  insert into public.rate_limit_buckets (chave, janela_inicio, contador, updated_at)
  values (p_chave, now(), 1, now())
  on conflict (chave) do update set
    contador = case
      when rate_limit_buckets.janela_inicio < now() - v_janela then 1
      else rate_limit_buckets.contador + 1
    end,
    janela_inicio = case
      when rate_limit_buckets.janela_inicio < now() - v_janela then now()
      else rate_limit_buckets.janela_inicio
    end,
    updated_at = now()
  returning contador into v_contador;

  return v_contador <= p_limite;
end;
$$;

grant execute on function public.check_rate_limit(text, integer, integer)
  to anon, authenticated, service_role;

comment on table public.rate_limit_buckets is
  'Rate limiting em nível de aplicação (B8): contagem por chave + janela fixa. Só a função check_rate_limit() (SECURITY DEFINER) escreve aqui.';
comment on function public.check_rate_limit(text, integer, integer) is
  'Rate limit por chave: true enquanto dentro do limite, false quando excede (429 com Retry-After nas Edge Functions). Janela fixa, não deslizante.';

commit;

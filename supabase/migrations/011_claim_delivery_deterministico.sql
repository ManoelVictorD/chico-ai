-- ============ Migração 011 — claim_delivery determinístico ============
-- Chico Aí — nascida de EVIDÊNCIA: o E2E 2026-12-06 ~19:15 mostrou que
-- `claim_delivery` pegava um entregador qualquer do usuário — `select id
-- into ... from couriers where user_id = auth.uid() ...` sem ORDER BY nem
-- LIMIT devolve a primeira linha em ordem arbitrária. Com mais de um
-- cadastro de entregador aprovado + disponível para o mesmo usuário (o
-- E2E acumula um por execução; na produção um usuário tem um só perfil,
-- mas nada impede dois), a entrega era atribuída ao entregador ERRADO —
-- e a posição GPS depois era recusada ("Só o entregador designado pode
-- enviar a posição desta entrega"), porque o courier_id enviado não era
-- o designado. Correção: o mais recente vence (order by criado_em desc
-- limit 1) — determinístico, e o perfil atual do motoboy é o que vale.
-- O arquivo 003 foi corrigido junto (mesma linha), para um build limpo
-- não reintroduzir o comportamento — o histórico continua append-only:
-- é esta 011 que corrige o banco já aplicado.
-- Idempotente. RLS intacto (a função já é SECURITY DEFINER).
--
-- ROLLBACK (documentado): restaurar o banco do backup do Supabase, ou
-- recriar a função com o corpo da 003 (sem ORDER BY / LIMIT).

begin;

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
  -- DETERMINÍSTICO: se o usuário tiver mais de um cadastro aprovado +
  -- disponível, vale o mais recente (o perfil atual do motoboy). Sem
  -- ORDER BY, o Postgres devolvia um qualquer — e a entrega ia para o
  -- entregador errado (o GPS depois recusava a posição).
  -- A coluna é created_at (não criado_em — a 003 usa created_at em
  -- couriers); corrigido de fato na 012.
  select id into v_courier_id from public.couriers
  where user_id = auth.uid() and status = 'aprovado' and disponivel = true
  order by created_at desc, id desc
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

commit;

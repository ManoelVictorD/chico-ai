-- ============ Migração 013 — Limpeza dos dados de teste E2E do catálogo ============
-- Chico Aí — nascida de EVIDÊNCIA (verificação visual 2026-12-06 ~16:37): o
-- catálogo ao vivo exibia 5 comércios "Lanchonete E2E" IDÊNTICOS (Rua E2E,
-- 100, telefone +5538999999999) — lixo deixado pelas 5 runs do E2E
-- (2026-12-06). O app deveria nascer VAZIO. Esta migração remove os 5
-- comércios e TODOS os dados dependentes deles, na ordem certa das FKs.
--
-- ALVO (verificado ao vivo via REST anon em 2026-12-06 ~19:50, antes de
-- escrever esta migração — 5 linhas, todas fonte='e2e', status='ativo'):
--   E2E-mxc7n2et, E2E-mxc7xpcv, E2E-mxc861qa, E2E-mxc8hp0t, E2E-mxc8lp5i
-- O predicado é exato (nome + endereço + telefone + fonte='e2e') — nenhum
-- comércio real casa com ele. Se um dia houver um comércio real chamado
-- "Lanchonete E2E" (não há), ele NÃO seria removido sem fonte='e2e'.
--
-- ORDEM DAS FKs (o que trava se for na ordem errada):
--   orders.business_id é ON DELETE RESTRICT → os pedidos têm que sair
--   ANTES dos comércios. appointments.service_id é ON DELETE RESTRICT →
--   os agendamentos têm que sair ANTES dos produtos. O resto é CASCADE ou
--   SET NULL, mas é apagado explicitamente aqui para não deixar órfão nem
--   depender de cascade implícito.
-- Ordem: courier_locations → deliveries → order_messages →
-- order_status_history → complaints (+ complaint_events em cascade) →
-- notifications → appointments → coupons → orders → promotions →
-- products → offers → favorites → registrations → subscription_events →
-- support_tickets → couriers (só os vinculados a estes comércios) →
-- businesses. (events e help_articles não têm vínculo E2E; ficam.)
--
-- ANTI-POLUIÇÃO (para o futuro — mesma migração): a função
-- cleanup_e2e_business(p_business_id) apaga UM comércio de teste e seus
-- dependentes. Só admin pode chamar (is_admin) e só comércios com
-- fonte='e2e' são aceitos — um comércio real NUNCA é apagado por ela. O
-- E2E (e2e-test.js, §24) chama esta função ao final de cada run, com o
-- token do admin de teste — nenhuma run futura deixa lixo no catálogo.
--
-- ROLLBACK (documentado): a exclusão é destrutiva e NÃO tem "down
-- migration" (as migrations são append-only). São dados de TESTE, gerados
-- pelo E2E — o rollback é re-rodar o E2E (ele recria um comércio de teste
-- idêntico) ou restaurar o banco do backup do Supabase / da exportação
-- periódica (workflow backup-export.yml). Nada de dado real é tocado.
--
-- Idempotente: re-rodar não falha (os DELETEs casam 0 linhas; a função é
-- CREATE OR REPLACE). A verificação final ABORTA a transação se restar
-- algum comércio E2E (raise exception) — a migração falha alto em vez de
-- declarar sucesso com lixo restante.

begin;

-- ---------- 0. Conjunto-alvo (os 5 comércios de teste) ----------
create temp table e2e_biz on commit drop as
select id from public.businesses
where nome = 'Lanchonete E2E'
  and endereco = 'Rua E2E, 100'
  and telefone = '+5538999999999'
  and fonte = 'e2e';

do $$
declare
  v_n integer;
begin
  select count(*) into v_n from e2e_biz;
  raise notice '013: comércios E2E a remover: %', v_n;
end $$;

-- ---------- 1. Posições de GPS das entregas destes comércios ----------
delete from public.courier_locations
where delivery_id in (
  select id from public.deliveries where business_id in (select id from e2e_biz)
);

-- ---------- 2. Entregas ----------
delete from public.deliveries
where business_id in (select id from e2e_biz);

-- ---------- 3. Chat dos pedidos ----------
delete from public.order_messages
where order_id in (
  select id from public.orders where business_id in (select id from e2e_biz)
);

-- ---------- 4. Histórico de status dos pedidos ----------
delete from public.order_status_history
where order_id in (
  select id from public.orders where business_id in (select id from e2e_biz)
);

-- ---------- 5. Reclamações (complaint_events some em cascade) ----------
delete from public.complaints
where business_id in (select id from e2e_biz);

-- ---------- 6. Notificações ----------
delete from public.notifications
where business_id in (select id from e2e_biz)
   or order_id in (
     select id from public.orders where business_id in (select id from e2e_biz)
   );

-- ---------- 7. Agendamentos (ANTES dos produtos — RESTRICT em service_id) ----------
delete from public.appointments
where business_id in (select id from e2e_biz);

-- ---------- 8. Cupons gerados por estes comércios/pedidos ----------
delete from public.coupons
where business_id in (select id from e2e_biz)
   or order_id_origem in (
     select id from public.orders where business_id in (select id from e2e_biz)
   );

-- ---------- 9. Pedidos (ANTES dos comércios — RESTRICT em business_id) ----------
delete from public.orders
where business_id in (select id from e2e_biz);

-- ---------- 10. Promoções, produtos, ofertas, favoritos, registros ----------
delete from public.promotions
where business_id in (select id from e2e_biz);

delete from public.products
where business_id in (select id from e2e_biz);

delete from public.offers
where business_id in (select id from e2e_biz);

delete from public.favorites
where business_id in (select id from e2e_biz);

delete from public.registrations
where business_id in (select id from e2e_biz);

-- ---------- 11. Eventos de assinatura e tickets de suporte ----------
delete from public.subscription_events
where business_id in (select id from e2e_biz);

delete from public.support_tickets
where business_id in (select id from e2e_biz);

-- ---------- 12. Motoboys vinculados a estes comércios ----------
-- (Os do pool, com business_id NULL, NÃO são destes comércios — ficam.
--  O E2E remove os dele via REST com o token do admin; ver e2e-test.js §24.)
delete from public.couriers
where business_id in (select id from e2e_biz);

-- ---------- 13. Os 5 comércios ----------
delete from public.businesses
where id in (select id from e2e_biz);

-- ---------- 14. Verificação: não pode restar NENHUM comércio E2E ----------
do $$
declare
  v_restam integer;
begin
  select count(*) into v_restam from public.businesses
  where nome = 'Lanchonete E2E'
    and endereco = 'Rua E2E, 100'
    and telefone = '+5538999999999'
    and fonte = 'e2e';
  if v_restam > 0 then
    raise exception '013: ainda restam % comércios E2E no catálogo — limpeza incompleta.', v_restam;
  end if;
  raise notice '013: catálogo limpo — 0 comércios E2E restantes.';
end $$;

-- ============ 15. Função de limpeza de comércio de teste (uso futuro) ============
-- Apaga UM comércio de teste (fonte='e2e') e todos os seus dependentes,
-- na mesma ordem da limpeza acima. Só admin (is_admin) pode chamar e só
-- comércio de teste é aceito. O E2E chama esta função ao final de cada run
-- (com o token do admin de teste) — é a garantia de que nenhuma run futura
-- deixa lixo no catálogo de produção.
create or replace function public.cleanup_e2e_business(p_business_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fonte text;
begin
  if not public.is_admin() then
    raise exception 'Só admin pode limpar dados de teste.';
  end if;
  select fonte into v_fonte from public.businesses where id = p_business_id;
  if v_fonte is null then
    raise exception 'Comércio não encontrado.';
  end if;
  if v_fonte <> 'e2e' then
    raise exception 'Só comércios de teste (fonte=e2e) podem ser removidos por esta função.';
  end if;

  delete from public.courier_locations
  where delivery_id in (
    select id from public.deliveries where business_id = p_business_id
  );
  delete from public.deliveries where business_id = p_business_id;
  delete from public.order_messages
  where order_id in (
    select id from public.orders where business_id = p_business_id
  );
  delete from public.order_status_history
  where order_id in (
    select id from public.orders where business_id = p_business_id
  );
  delete from public.complaints where business_id = p_business_id;
  delete from public.notifications
  where business_id = p_business_id
     or order_id in (
       select id from public.orders where business_id = p_business_id
     );
  delete from public.appointments where business_id = p_business_id;
  delete from public.coupons
  where business_id = p_business_id
     or order_id_origem in (
       select id from public.orders where business_id = p_business_id
     );
  delete from public.orders where business_id = p_business_id;
  delete from public.promotions where business_id = p_business_id;
  delete from public.products where business_id = p_business_id;
  delete from public.offers where business_id = p_business_id;
  delete from public.favorites where business_id = p_business_id;
  delete from public.registrations where business_id = p_business_id;
  delete from public.subscription_events where business_id = p_business_id;
  delete from public.support_tickets where business_id = p_business_id;
  delete from public.couriers where business_id = p_business_id;
  delete from public.businesses where id = p_business_id;
end;
$$;

-- A função é SECURITY DEFINER e checa is_admin() por dentro; o GRANT é
-- para authenticated (o E2E chama com o JWT do admin de teste). Anon NÃO
-- recebe o GRANT — sem JWT, nem chega na checagem.
grant execute on function public.cleanup_e2e_business(text) to authenticated;

commit;

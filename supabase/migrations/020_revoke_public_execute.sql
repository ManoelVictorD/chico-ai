-- 020 — Endurecer SECURITY DEFINER (B16) + bucket fotos (B24).
--
-- ACHADO (auditoria dupla 09/12/2026, passada 2 — re-auditoria do zero):
-- o Postgres concede EXECUTE a PUBLIC em função nova por padrão, e nenhuma
-- migration anterior fazia REVOKE EXECUTE FROM public. Resultado: TODAS as
-- funções SECURITY DEFINER eram chamáveis via RPC por qualquer um com a
-- anon key — inclusive `generate_coupon()`, que NÃO tem check de autorização
-- interno e insere um cupom ativo para qualquer cliente/comércio/valor
-- passado como parâmetro. As demais funções sensíveis (place_order,
-- admin_set_role, resolve_complaint etc.) têm check interno e não eram
-- exploráveis, mas o EXECUTE a PUBLIC violava a B16 da baseline.
--
-- CORREÇÃO: REVOKE de PUBLIC em todas as SECURITY DEFINER + GRANT só ao
-- papel que realmente precisa. Chamadas internas entre funções SECURITY
-- DEFINER continuam funcionando (rodam como o dono, postgres). As únicas
-- funções que MANTÊM o EXECUTE a PUBLIC são as auxiliares chamadas PELAS
-- POLÍTICAS RLS — is_admin(), is_business_owner(), is_order_courier() —
-- exceção documentada da B16 (revogar quebraria toda leitura; são só
-- booleanos read-only que devolvem false para quem não tem o papel).
--
-- Também: check_rate_limit() passa a ser só service_role (antes anon +
-- authenticated + service_role) — ela é chamada só pelas Edge Functions
-- com o cliente admin, e a chave é fornecida pelo chamador: com acesso
-- anônimo, qualquer um poderia encher o balde de outro usuário e travar
-- as operações dele com 429.
--
-- E o bucket fotos (B24): a política de INSERT aceitava qualquer arquivo
-- de qualquer usuário autenticado (sem pasta por dono, sem extensão, sem
-- limite de tipo/tamanho). O app não faz upload (fotos são URL externa em
-- v1), então o aperto não quebra nada: INSERT passa a exigir pasta do
-- próprio usuário + extensão de imagem, e o bucket ganha file_size_limit
-- (5 MB) + allowed_mime_types.
--
-- Idempotente: REVOKE/GRANT repetidos não dão erro; DROP POLICY IF EXISTS
-- antes de recriar; UPDATE do bucket é repetível.

-- ============ 1. REVOKE de PUBLIC em todas as SECURITY DEFINER ============

-- RPCs de usuário (o GRANT volta logo abaixo, só para authenticated).
revoke execute on function public.place_order(text, jsonb, text, text, text, text, text, boolean, text, text) from public;
revoke execute on function public.claim_delivery(text) from public;
revoke execute on function public.admin_set_role(uuid, text) from public;
revoke execute on function public.confirm_receipt(text) from public;
revoke execute on function public.confirm_pickup(text, text) from public;
revoke execute on function public.confirm_delivery(text, text) from public;
revoke execute on function public.cleanup_e2e_business(text) from public;
revoke execute on function public.open_complaint(text, text, text, text, text) from public;
revoke execute on function public.resolve_complaint(text, text, text, integer) from public;
revoke execute on function public.confirm_complaint_refund(text) from public;
revoke execute on function public.reject_complaint_refund(text) from public;
revoke execute on function public.reopen_complaint(text, text) from public;
revoke execute on function public.confirm_refund_sent(text, text) from public;

-- Leitura pública intencional (o GRANT volta abaixo, para anon + authenticated).
revoke execute on function public.preco_vigente(text) from public;
revoke execute on function public.increment_business_counter(text, text) from public;
revoke execute on function public.apply_complaint_defaults() from public;
revoke execute on function public.cancel_unconfirmed_orders() from public;
revoke execute on function public.chat_partner_id(text) from public;

-- Primitiva interna de rate limiting (o GRANT volta abaixo, só service_role).
revoke execute on function public.check_rate_limit(text, integer, integer) from public;

-- Só interna (chamada por outras SECURITY DEFINER): sem GRANT — ninguém
-- chama via API. Sem isso, generate_coupon() cunhava cupom para qualquer
-- um (achado da auditoria dupla 09/12, passada 2).
revoke execute on function public.generate_coupon(uuid, text, text, integer, integer, text, text) from public;

-- Triggers/validadores: só fazem sentido no contexto do trigger (lêem
-- NEW/OLD); sem GRANT — o trigger dispara como o dono da função.
revoke execute on function public.handle_new_user() from public;
revoke execute on function public.prevent_role_escalation() from public;
revoke execute on function public.prevent_business_privilege_escalation() from public;
revoke execute on function public.prevent_notification_tamper() from public;
revoke execute on function public.prevent_courier_privilege_escalation() from public;
revoke execute on function public.prevent_message_tamper() from public;
revoke execute on function public.log_audit() from public;
revoke execute on function public.validate_delivery_creation() from public;
revoke execute on function public.validate_delivery_transition() from public;
revoke execute on function public.validate_appointment() from public;
revoke execute on function public.validate_appointment_transition() from public;
revoke execute on function public.validate_courier_location() from public;
revoke execute on function public.validate_order_message() from public;
revoke execute on function public.validate_promotion() from public;
revoke execute on function public.handle_order_status_change() from public;
revoke execute on function public.sync_delivery_to_order() from public;
revoke execute on function public.notify_new_message() from public;
revoke execute on function public.notify_pool_delivery() from public;
revoke execute on function public.cleanup_courier_location() from public;

-- NÃO revogadas (exceção B16, auxiliares de política RLS — precisam de
-- EXECUTE a PUBLIC para a política funcionar): is_admin(),
-- is_business_owner(text), is_order_courier(text).

-- ============ 2. GRANT só ao papel que realmente precisa ============

-- RPCs de usuário: só authenticated (todas conferem auth.uid()/papel por dentro).
grant execute on function public.place_order(text, jsonb, text, text, text, text, text, boolean, text, text) to authenticated;
grant execute on function public.claim_delivery(text) to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
grant execute on function public.confirm_receipt(text) to authenticated;
grant execute on function public.confirm_pickup(text, text) to authenticated;
grant execute on function public.confirm_delivery(text, text) to authenticated;
grant execute on function public.cleanup_e2e_business(text) to authenticated;
grant execute on function public.open_complaint(text, text, text, text, text) to authenticated;
grant execute on function public.resolve_complaint(text, text, text, integer) to authenticated;
grant execute on function public.confirm_complaint_refund(text) to authenticated;
grant execute on function public.reject_complaint_refund(text) to authenticated;
grant execute on function public.reopen_complaint(text, text) to authenticated;
grant execute on function public.confirm_refund_sent(text, text) to authenticated;

-- Dado público por desenho: preço vigente (catálogo) e contador de
-- visualizações/cliques (risco aceito no THREAT-MODEL — métrica de vaidade).
grant execute on function public.preco_vigente(text) to anon, authenticated;
grant execute on function public.increment_business_counter(text, text) to anon, authenticated;

-- Manutenção agendada (workflows do GitHub Actions, anon key — sem
-- parâmetro, só processam item vencido/encalado).
grant execute on function public.apply_complaint_defaults() to anon, authenticated;
grant execute on function public.cancel_unconfirmed_orders() to anon, authenticated;

-- Auxiliar de política RLS (usa auth.uid(), devolve null para não-parte).
grant execute on function public.chat_partner_id(text) to anon, authenticated;

-- Rate limiting: SÓ service_role — as Edge Functions chamam com o cliente
-- admin; anon/authenticated não precisam (e não podem encher o balde alheio).
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

-- ============ 3. Bucket fotos: INSERT com pasta por dono + extensão (B24) ============

drop policy if exists "fotos_insert_auth" on storage.objects;
create policy "fotos_insert_auth"
  on storage.objects for insert
  with check (
    bucket_id = 'fotos'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

update storage.buckets
  set file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
  where id = 'fotos';

-- 021 — Fechar os resíduos da 020: grants explícitos sobreviventes + sobrecargas velhas.
--
-- ACHADO (auditoria dupla 09/12/2026, frente 1B — verificado ao vivo na run #33):
--   (1) check_rate_limit() continua chamável por anônimo (probe → HTTP 200).
--       Causa: a 014 concedeu explicitamente
--       `GRANT EXECUTE ... TO anon, authenticated, service_role;` e a 020 só
--       fez `REVOKE ... FROM public` — grants explícitos a anon/authenticated
--       sobrevivem ao REVOKE de PUBLIC. A 020 re-concedeu só a service_role,
--       mas isso NÃO remove os grants explícitos anteriores.
--   (2) place_order() tem 3 sobrecargas vivas (v1 de 001, v2 de 002, v4 de 008).
--       A 009 dropou só a v3 e a 020 revogou PUBLIC só da v4. As antigas
--       (v1/v2, sem cupom e sem idempotência) seguem com EXECUTE a PUBLIC
--       (default do Postgres para função nova — 001/002 nunca concederam
--       nada explicitamente). O app e o E2E chamam SÓ a v4 (10 args, com
--       p_retirada + p_idempotencia + p_cupom_codigo — verificado em
--       src/api/supabase-repo.ts, único rpc('place_order') do repo).
--
-- CORREÇÃO (REVOKE, não DROP — reversível e mais seguro):
--   - check_rate_limit: REVOKE de anon e authenticated; service_role fica
--     (as Edge Functions chamam com o cliente admin — verificado em
--     supabase/functions/mp-webhook/index.ts: admin.rpc('check_rate_limit')).
--   - place_order v1/v2: REVOKE de PUBLIC, anon e authenticated. A v4 fica
--     intacta (grant a authenticated, dado pela 020).
--   - Varredura completa dos `GRANT EXECUTE ON FUNCTION` de 001–020: nenhum
--     outro grant explícito a anon/authenticated/PUBLIC sobreviveu sem
--     cobertura da 020 — os demais (increment_business_counter,
--     apply_complaint_defaults, cancel_unconfirmed_orders, chat_partner_id,
--     preco_vigente) são intencionais e foram re-concedidos pela própria 020.
--
-- Idempotente: REVOKE de um grant inexistente emite só WARNING, não erro.

begin;

-- (1) check_rate_limit: só service_role (Edge Functions). Anon e
-- authenticated perdem o acesso — o grant explícito da 014 morre aqui.
revoke execute on function public.check_rate_limit(text, integer, integer) from anon, authenticated;

-- (2) place_order v1 (001, 7 args, sem retirada/cupom/idempotência):
-- sobrecarga obsoleta, sem uso no app — trancada para todo mundo.
revoke execute on function public.place_order(text, jsonb, text, text, text, text, text) from public, anon, authenticated;

-- (3) place_order v2 (002, 8 args, + p_retirada): mesma situação da v1.
revoke execute on function public.place_order(text, jsonb, text, text, text, text, text, boolean) from public, anon, authenticated;

commit;

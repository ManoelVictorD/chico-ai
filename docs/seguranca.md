# Segurança — Chico Aí

> O Chico Aí lida com DADOS REAIS DE CLIENTES (usuários, comerciantes,
> pedidos, pagamentos) e com DINHEIRO DE VERDADE (Mercado Pago). A segurança
> é o ponto mais sensível do app — e a preocupação é constante e justificada.
> Tudo aqui dentro das camadas de segurança.

## Baseline §2 (apps back-end / dados de usuário) — verificação

A baseline completa está em `~/workspace/seguranca-baseline-projetos.md`
(§2, 13 itens). A verificação com evidência está no relatório de setup
(`~/workspace/chico-ai-setup-relatorio.md`). Resumo:

| # | Item | Status | Evidência |
|---|---|---|---|
| B1 | Autenticação forte | PASS | E-mail + senha forte (mín. 12, letra + número) + confirmação de e-mail + Google OAuth 2.0 + verificação de senha vazada (HaveIBeenPwned, k-anonymity — `src/lib/pwned.ts`, integrada no cadastro e na troca de senha; alternativa gratuita ao "Leaked password protection" Pro). 2FA por SMS removido (decisão do Manoel); TOTP futuro/opcional. |
| B2 | RLS em TODAS as tabelas | PASS | RLS habilitado em todas as tabelas (001–008) + políticas por nível (anon só leitura pública; authenticated só os próprios dados; admin só via `admin_set_role`). Verificado via `pg_tables` + `pg_policies` no workflow de migração. |
| B3 | TLS 1.2+ | PASS | Supabase impõe TLS (o pooler usa `PGSSLMODE=require`); o app é servido por HTTPS (GitHub Pages). |
| B4 | Criptografia em repouso | PASS | Padrão do Supabase (disco criptografado, gerenciado). |
| B5 | Segredos só em env vars | PASS | `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` em GitHub Secrets (nunca no código); senha do banco em GitHub Secret; segredos do MP no Vault (`mp_access_token_vault_id`, `mp_webhook_secret_vault_id` — só o UUID, nunca o segredo). |
| B6 | Log de auditoria append-only | PASS | `audit_log` (trigger em businesses, products, orders, offers, complaints, coupons, complaint_events, promotions, order_messages) + `order_status_history` + `subscription_events` + `complaint_events`. Só a lista de colunas alteradas, nunca valores. |
| B7 | LGPD | PASS | Minimização (só os dados necessários); consentimento (cadastro); direito à exclusão (cascade em `auth.users` → `profiles`); posição do motoboy SÓ durante a entrega ativa e APAGADA ao fim; telefone do cliente só visível ao comerciante nos pedidos dele (RLS). |
| B8 | Rate limiting | PASS (aplicação) | Limitador em nível de aplicação nas 5 Edge Functions (migração 014: tabela `rate_limit_buckets` + RPC `check_rate_limit` — contador por chave + janela fixa de 60 s; excedeu → 429 com `Retry-After`). Limites: preferência 10/min por usuário, assinatura 5/min, reembolso 5/min, webhooks 120/min por IP. Falha do RPC → fail-open registrado (o JWT/HMAC continua valendo). Limitação honesta: janela fixa, não deslizante; o rate limiting de plataforma continua pago (não existe no Free). Bloqueio progressivo de login: Supabase Auth (verificado: E2E bateu no `over_email_send_rate_limit` 429 em 06/12/2026). CORS restrito nas 5 funções. |
| B9 | Validação server-side | PASS | Total do pedido calculado no servidor (`place_order`); promoção e cupom validados no servidor; devolução consensual com valor server-side; anti-escalação por triggers. |
| B10 | Anti-injeção | PASS | Queries parametrizadas (PostgREST + RPCs com parâmetros); `increment_business_counter` valida o campo contra uma lista fechada (nunca vai para SQL sem validação). |
| B11 | Uploads seguros | PASS | Bucket `fotos` (leitura pública; escrita só autenticado; delete só dono/admin). Sem execução de arquivo (só imagem). |
| B12 | Backup/restore testado | PARCIAL | PITR NÃO existe no Free (é Pro). Alternativa gratuita IMPLEMENTADA: exportação diária com `pg_dump` (workflow `.github/workflows/backup-export.yml`, artefato com retenção de 7 dias, registro em `docs/backup-registros.md`). RPO 24 h, RTO ~1 h. O restore NÃO foi testado contra o banco real (sem segundo projeto nem acesso à senha fora dos Secrets) — registrado com honestidade em `docs/backup-registros.md`. |
| B13 | Nunca armazenar dado de cartão | PASS | O app nunca vê o cartão (o MP processa o pagamento na página dele). O banco só guarda `mp_preference_id`, `mp_payment_id`, `mp_status`, `mp_init_point` (IDs e status, nunca dado de cartão). |

## Camadas adicionais de segurança

| Camada | Status | Evidência / motivo |
|---|---|---|
| MFA/2FA para a conta do painel Supabase | AÇÃO DO MANOEL | Ativar no painel (Account → Security → 2FA) — é um passo manual dele, não automatizável por mim. |
| MFA/2FA para o admin do app (TOTP) | FUTURO/OPCIONAL | O Supabase Auth tem MFA (TOTP) gratuito e disponível, mas a UI de enrollment/desafio NÃO está construída. O 2FA por SMS foi REMOVIDO por decisão do Manoel (custo + suporte). |
| Backups automáticos / PITR | PARCIAL | PITR NÃO disponível no Free (Pro). Alternativa gratuita implementada: exportação diária com `pg_dump` (`.github/workflows/backup-export.yml`, retenção 7 dias, registro em `docs/backup-registros.md`). RPO 24 h, RTO ~1 h. Restore ainda NÃO testado (sem segundo projeto). |
| Endurecimento do Auth | PASS | Confirmação de e-mail obrigatória (padrão do Supabase); senha forte (mín. 12 + letra + número, validada no cliente e no Auth) + verificação de senha vazada via HIBP k-anonymity (`src/lib/pwned.ts` — cadastro e troca de senha; fail open se o HIBP cair); expiração de sessão (padrão); proteção contra força bruta (rate limiting do Auth). |
| Controles de sessão (alternativa gratuita ao Pro) | PASS (aplicação) | Timeout de inatividade de 30 min no app (`src/lib/session.ts` — encerra a sessão com aviso) + gestão de sessões (tabela `user_sessions`, migration 018 — registro por aparelho, heartbeat de 5 min, lista na tela da conta e "Encerrar outras sessões"; o aparelho revogado sai sozinho ao voltar a ficar visível). Tudo fail open: sem tabela ou sem rede, nada quebra o login. Limitação honesta: time-box absoluto e revogação de refresh token no servidor continuam exigindo o Pro. |
| Leaked password protection | PASS (aplicação) | A opção do painel (Auth → Policies → Leaked password protection) é PRO — o Free rejeita ligar ("available on Pro Plans and up"). Alternativa gratuita IMPLEMENTADA: verificação HaveIBeenPwned com k-anonymity no cadastro e na troca de senha (`src/lib/pwned.ts` — só os 5 primeiros caracteres do SHA-1 saem do aparelho; senha vazada é rejeitada com mensagem em pt-BR; HIBP fora do ar → fail open, sem bloquear). Limitação honesta: a checagem é no app (único caminho de cadastro suportado); uma chamada direta à API do Auth contornaria — o mitigador é o mínimo de 12 aplicado também no provedor. |
| Rate limiting nas Edge Functions + CORS restrito | PASS | CORS restrito à origem do app (`https://manoelvictord.github.io` + `http://localhost:5173`) nas 5 Edge Functions. Rate limiting em nível de aplicação implementado (migração 014 — ver B8). |
| Security headers + CSP no PWA | PASS (CSP) | CSP via `<meta>` no `index.html` (o GitHub Pages não permite headers de servidor). `netlify.toml` tem os headers completos para Netlify/Vercel. |
| Log de auditoria (pgAudit + logs de auth) | PARCIAL | O `audit_log` da aplicação + os logs de auth do Supabase cobrem as ações sensíveis (aprovação de comerciante, mudança de role, resolução de reclamação). O pgAudit NÃO está habilitado (requer configuração no painel; não é essencial — o audit_log já cobre). |
| Restrição de IP / rede | PARCIAL (aplicação) | Restrição de IP de plataforma é recurso pago (Pro+) — não viável no Free. Alternativa em nível de aplicação IMPLEMENTADA: allowlist opcional por variável de ambiente nos 2 webhooks do MP (`MP_WEBHOOK_IP_ALLOWLIST`, `MP_SUBSCRIPTION_WEBHOOK_IP_ALLOWLIST` — IPs/CIDRs, fora da lista → 403). Sem a variável, NÃO bloqueia nada (o HMAC é a validação de origem). Funções chamadas pelo app NÃO podem ter allowlist (o cliente chama de qualquer IP) — documentado, não implementado nelas. Atenção: o Mercado Pago NÃO publica faixa oficial de IPs dos webhooks atuais — NÃO configure uma faixa inventada; o HMAC-SHA256 continua sendo a validação de origem. |
| WAF (Cloudflare) | NÃO VIÁVEL (agora) | O app é servido pelo `github.io` (sem domínio próprio) — um WAF na frente exigiria domínio próprio + Cloudflare (gratuito, mas com configuração). O GitHub Pages já inclui CDN + proteção DDoS. Registrar como pendência (quando houver domínio próprio). |
| Database Webhooks / Vault | PASS | Vault configurado para os segredos do MP (por comerciante, via `mp_access_token_vault_id` / `mp_webhook_secret_vault_id` — só o UUID no banco, nunca o segredo). As Edge Functions leem o Vault com `service_role`. |
| MFA (Supabase Auth) | FUTURO | Ver acima (TOTP futuro/opcional). |

## Pagamentos (Mercado Pago) — subitem específico

> Dinheiro de verdade, dados de pagamento. Rigor redobrado.

| Proteção | Status | Evidência |
|---|---|---|
| Credenciais do MP (access token, public key) SÓ no Vault/segredos | PASS | O access token do comerciante fica no Vault (`mp_access_token_vault_id` — só o UUID no banco); a public key fica no cadastro do comerciante (é pública por desenho). NUNCA no código, nunca no cliente, nunca em log. |
| Validação HMAC-SHA256 do webhook do MP | PASS (código) | `mp-webhook` e `mp-subscription-webhook` validam o `x-signature` contra os segredos de todos os comércios (Vault). Notificação sem assinatura válida é rejeitada (401). **Pendente de deploy** (a função precisa ser implantada — bloqueada na `service_role key` + access token do Supabase). |
| NUNCA armazenar dados de cartão | PASS | O app nunca vê o cartão (o MP processa na página dele). Só `mp_preference_id`, `mp_payment_id`, `mp_status`, `mp_init_point`. |
| Todos os valores calculados e validados NO SERVIDOR | PASS | Total, descontos (promoção/cupom), devolução consensual — tudo no `place_order` / `resolve_complaint` (SECURITY DEFINER). O cliente nunca define um valor. |
| Idempotência no webhook | PASS (código) | O `mp-webhook` é idempotente (não processa a mesma notificação 2× — verifica o `mp_payment_id`/`mp_status` antes de atualizar). **Pendente de deploy** (idem acima). |
| Idempotência na criação de preferência/pagamento | PASS (código) | `create-mp-preference` é idempotente (devolve a preferência existente). O `place_order` tem chave de idempotência (retry não duplica o pedido nem cobra 2×). |
| MP access token do comerciante é segredo dele | PASS | Cada comerciante com o seu (Vault por comerciante; RLS). O token da ASSINATURA é o da Armadaine (conta do Manoel) — separado. |
| Devolução consensual só com os dois consentimentos e registrada | PASS | `resolve_complaint` (opção `devolver_valor`) + `confirm_complaint_refund` (cliente confirma) + execução: Pix via `confirm_refund_sent` (comerciante confirma) ou MP estorno via Edge Function `mp-refund` (`POST /v1/payments/{id}/refunds`, valor parcial = o item, server-side). Valor server-side. Registro: valor, forma, data, os dois consentimentos, `devolucao_mp_refund_id`. Sem os dois consentimentos, NÃO há devolução em dinheiro. **Pendente de deploy** (a função precisa ser implantada — bloqueada na `service_role key` + access token do Supabase). |
| Reembolso idempotente (nunca 2× o mesmo pagamento) | PASS (código) | `mp-refund`: se a reclamação já tem `devolucao_mp_refund_id`, devolve o existente sem chamar o MP; a chamada usa `X-Idempotency-Key: mp-refund:<complaint_id>` (o MP deduplica o retry); a gravação é condicional (só quando `devolucao_status='pendente'`). **Pendente de deploy** (idem acima). |
| Captura do pagamento só após a confirmação do comerciante | AVALIADO — NÃO VIÁVEL no Checkout Pro atual; modelo atual MANTIDO | **Veredito (pesquisa na documentação oficial do MP, 2026-12-06):** o Checkout Pro como usado hoje (`POST /checkout/preferences`) NÃO tem autorização/captura separadas — a preferência captura na aprovação do pagamento, sem parâmetro de `capture_mode`. A separação EXISTE na API de Orders do MP (`POST /v1/orders` com `capture_mode: "manual"` + `POST /v1/orders/{id}/capture` — reserva por até 5 dias, só o valor integral, só cartão; Pix/boleto não reservam), que é o motor do Checkout Pro Orders — mas migrar `create-mp-preference` para Orders API é outro projeto (nova função de captura, webhook `orders_v2`, expiração da reserva em 5 dias, Pix fora). **Decisão:** modelo atual MANTIDO — o pagamento por cartão online continua capturado na aprovação; se o pedido já pago for cancelado, a resolução é CUPOM/CRÉDITO no valor do pedido (nunca estorno sem consentimento). Fontes: [Reservar, capturar e cancelar valores — MP Developers](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/reserve-capture-cancel) e [Create order — API Reference](https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro/create-order/post). |
| Erro transitório no MP → retry; pedido nunca se perde | PASS (código) | `create-mp-preference` e `mp-webhook` têm retry com backoff (3 tentativas). Se o MP estiver fora, o pedido é salvo como `pendente` (não se perde) e o pagamento pode ser retomado. **Pendente de deploy** (idem acima). |

## Regras de ouro (nunca quebrar)

1. `service_role` NUNCA no cliente.
2. Segredos SÓ em env vars / Vault / GitHub Secrets.
3. Nenhuma validação confia no cliente (o servidor é a autoridade).
4. O app NUNCA remove dinheiro de ninguém sem consentimento (ver
   `docs/regras-de-negocio.md` §9).
5. RLS em TODAS as tabelas, sem exceção.
6. Nada de dado sensível em log (só a lista de colunas alteradas).



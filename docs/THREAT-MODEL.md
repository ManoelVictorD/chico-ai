# THREAT-MODEL — Chico Aí

Modelo de ameaças do marketplace. Ativos: dados dos comércios
(públicos), dados dos moradores que pedem (nome, endereço de entrega),
contas (email + senha), pedidos e comissões. O app guarda dados de
pessoas — nenhuma brecha é aceitável.

## Superfície de ataque

| Vetor | Mitigação implementada |
|---|---|
| Cliente adulterando o total do pedido | Total calculado no servidor (`place_order`, na migração 002) a partir dos preços do banco + taxa de entrega do comércio; o preço do cliente é ignorado. |
| Cliente criando pedido em comércio de outro / produto indisponível | `place_order` valida business_id, disponibilidade e existência de cada item; valida o pedido mínimo e a forma de recebimento (entrega/retirada); rejeita. |
| Escalação de privilégio (virar admin / ativar o próprio comércio / mudar o próprio plano / definir o segredo do Mercado Pago) | Trigger `prevent_business_privilege_escalation` (inclui `mp_access_token_vault_id`) + `prevent_role_escalation` no banco; papel definido por trigger no signup (sempre `morador`); só admin muda papel via `admin_set_role` e só admin vincula os segredos do Vault ao comércio. |
| Leitura de dados de outros usuários | RLS em **todas** as tabelas: morador lê só comércios ativos, ofertas e produtos de comércios ativos; pedidos só o cliente, o dono do comércio e o admin; favoritos só o próprio usuário; perfil só o próprio usuário ou admin. |
| Vazamento de segredo (access token / segredo do webhook do Mercado Pago) | Segredos ficam no **Vault do Supabase**; só a Edge Function (service_role) lê `vault.decrypted_secrets`; o cliente recebe só um booleano ("configurado ou não"); o comerciante não pode definir o Vault (trigger); os segredos nunca são logados. |
| Webhook falso do Mercado Pago (pagamento inventado) | `mp-webhook` valida a assinatura `x-signature` (HMAC-SHA256 com o segredo do webhook do comerciante) antes de qualquer atualização; sem assinatura válida → 401. O pagamento é buscado na API do MP com o access token do dono — o pedido só vira "confirmado" com o pagamento real aprovado. |
| Reembolso duplicado ou sem consentimento | `mp-refund` só executa com os dois consentimentos registrados (`devolucao_status='pendente'`) e só pelo dono do comércio ou admin; valor server-side (o do item); idempotente em duas camadas (`devolucao_mp_refund_id` gravado + `X-Idempotency-Key` por reclamação no MP). |
| Rajada de chamadas às Edge Functions (abuso/DoS) | Rate limiting em nível de aplicação (migração 014): contador por chave + janela de 60 s no banco; excedeu → 429 com `Retry-After`. Limites por função em `supabase/functions/*/index.ts`. |
| Cliente criando preferência de checkout em pedido de outro | `create-mp-preference` valida o JWT e exige `customer_id = auth.uid()`; o total cobrado é o total do banco (nunca o do cliente). |
| XSS (dado de comerciante renderizado no app) | React escapa a saída por padrão; CSP (`default-src 'self'`, sem scripts inline); sem `dangerouslySetInnerHTML` em lugar nenhum. |
| CSRF | Auth por token no header `Authorization` (sem cookie de auth); `form-action 'self'` no CSP. |
| Injeção de SQL | Queries parametrizadas / ORM (Supabase JS) no cliente; funções PL/pgSQL com parâmetros; `search_path` fixo nas funções SECURITY DEFINER. |
| Força bruta em login | Supabase Auth tem rate limiting embutido + bloqueio temporário; senha forte obrigatória (mín. 12, letra + número); recuperação por email. |
| Enumeração de contas | Mensagens de erro de auth traduzidas e genéricas (não revelam se o email existe). |
| Dependências vulneráveis | CI bloqueante: `npm audit --audit-level=high` + Trivy + Gitleaks; overrides de segurança (`tinypool 2.2.0` — ver abaixo). |
| Dados sensíveis em logs | `log_audit` grava só nomes de tabelas/colunas e ação — nunca valores; nada de dado pessoal em log de app. |

## Riscos aceitos (registrados, com gatilho de revisita)

| Risco | Por quê aceito | Gatilho de revisita |
|---|---|---|
| GHSA-82fw (MEDIUM, `@vitest/mocker` path traversal, dev-only) | Só afeta o ambiente de dev (vitest); não bloqueia o audit (`--audit-level=high`); o fix exige vitest 4.1.12 (major). Mesmo item aceito em mapa-vivo e repreco-27. | Subir para vitest 4.x quando o ecossistema estabilizar. |
| Sem OTP por WhatsApp | Não cabe no free tier (Twilio pago). Auth por email é suficiente para a escala. | Quando houver orçamento ou demanda real de login por telefone. |
| Sem rate limiting dedicado de API | ~~Plano free do Supabase não inclui rate limiter próprio. RLS + validação server-side mitigam; o volume da cidade (~7 mil hab.) é baixo.~~ **MITIGADO 2026-12-06 (migração 014):** limitador em nível de aplicação no banco (`rate_limit_buckets` + `check_rate_limit`) nas 5 Edge Functions — 429 com `Retry-After`; janela fixa (não deslizante) e fail-open documentado. O limitador de plataforma continua pago. | Se o uso crescer ou houver abuso detectado (ver os logs de 429). |
| Headers completos só na Netlify/Vercel | GitHub Pages não permite headers de servidor; a meta CSP cobre o essencial. | Se a hospedagem mudar para Netlify, os headers do `netlify.toml` passam a valer. |
| Contadores (visualizações/cliques) via RPC pública | `increment_business_counter` é chamável por qualquer um — um bot pode inflar os contadores. São métricas de vaidade, não financeiras; o dano é cosmético. | Se virar métrica de cobrança, trocar por contagem server-side com deduplicação. |

## O que NÃO é ameaça (fora de escopo, por desenho)

- O Pix é gerado como código copia-e-cola **do comerciante** — o app
  nunca toca no dinheiro, não guarda chave Pix de morador, não faz
  transferência. Fraude no pagamento é entre o morador e o banco dele.
- O cartão online é processado **pelo Mercado Pago**, não pelo app: o
  cliente paga na página do Mercado Pago e o app nunca vê número de
  cartão, CVV ou senha — sem PCI DSS no escopo do app (o cartão é
  processado pelo gateway). "Cartão na entrega" continua sendo na
  maquininha do comerciante.
- Fotos de produtos: em v1, só URL externa; o bucket `fotos` tem
  políticas RLS (dono/admin escrevem, público lê).

## Verificação

- `npm audit --audit-level=high` no CI (bloqueante).
- Gitleaks no CI (bloqueante).
- Trivy (filesystem) no CI.
- Testes de segurança em `tests/validation.test.ts` (cadastro, perfil,
  configurações de pagamento) e `tests/mercadopago.test.ts` (taxa,
  disponibilidade do checkout, retorno do Mercado Pago).
- Edge Functions checadas com Deno (`deno check supabase/functions/*/index.ts`).
- Revisão manual das migrações `001_init.sql` e `002_perfil_mercadopago.sql`
  a cada mudança de RLS.

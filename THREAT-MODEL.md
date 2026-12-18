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
| Cliente criando order de checkout em pedido de outro | `create-mp-preference` valida o JWT e exige `customer_id = auth.uid()`; o total cobrado é o total do banco (nunca o do cliente). |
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
| GHSA-82fw (MEDIUM, `@vitest/mocker` path traversal, dev-only) | RESOLVIDO: o repo já roda vitest 4.1.12 (conferido no package.json em 18/12/2026). | — |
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
- Gate estático de regressão de RLS no CI (`scripts/rls-guard.py`, job
  `Gate de RLS (A37)`) — falha o PR com tabela sem RLS, `USING (true)`
  fora de dado público, `SECURITY DEFINER` sem `search_path` ou sem check
  de autorização (e sem `REVOKE` de PUBLIC), ou segredo em código de cliente.

## Auditoria dupla 09/12 — passada 2 (re-auditoria independente, seção B)

Verificação feita por leitura direta das migrations 001–019 e das 6 Edge
Functions (código lido via API, não por resumo):

- **B14 (RLS por operação):** verificado — todas as 28 tabelas têm
  `ENABLE ROW LEVEL SECURITY` e políticas por operação (SELECT com USING,
  INSERT com WITH CHECK, UPDATE com USING + WITH CHECK, DELETE com USING;
  as `FOR ALL` têm USING e WITH CHECK). Os 3 `USING (true)` são só SELECT
  em dado público por desenho: `app_config`, `categories`, `events`.
- **B15 (grants):** verificado — nenhum `GRANT ... TO public` em tabela;
  `anon` só tem SELECT no catálogo público (`categories`, `promotions`).
- **B16 (SECURITY DEFINER):** **ACHADO E CORRIGIDO (migração 020).** O
  Postgres concede EXECUTE a PUBLIC em função nova por padrão, e nenhuma
  migration anterior fazia `REVOKE EXECUTE FROM public` — todas as 41
  funções SECURITY DEFINER eram chamáveis via RPC por qualquer um com a
  anon key. O caso grave: `generate_coupon()` não tem check de autorização
  interno e insere cupom ativo para qualquer cliente/comércio/valor
  passado — qualquer anônimo poderia cunhar cupom de desconto. As demais
  funções sensíveis têm check interno (`place_order`, `admin_set_role`,
  `resolve_complaint` etc. conferem `auth.uid()`/`is_admin()`), então não
  eram exploráveis, mas o EXECUTE a PUBLIC violava a baseline. A 020 faz
  o REVOKE de PUBLIC em todas e o GRANT só ao papel que precisa
  (`authenticated` para as RPCs de usuário; `anon, authenticated` para
  preço vigente, contador e as duas manutenções agendadas; `service_role`
  para `check_rate_limit`). Mantêm PUBLIC só as auxiliares de política
  RLS — `is_admin()`, `is_business_owner()`, `is_order_courier()` —
  exceção documentada da B16.
- **B16 — `check_rate_limit`:** antes era `anon, authenticated,
  service_role` e a chave é fornecida pelo chamador — qualquer um podia
  encher o balde de outro usuário e travar as operações dele com 429. A
  020 restringe a `service_role` (só as Edge Functions chamam, com o
  cliente admin).
- **B17 (views):** N/A — nenhuma view criada nas migrations.
- **B18 (autorização):** verificado em parte — nenhum papel/permissão é
  lido de `user_metadata` (só dado de perfil: nome, telefone, endereço,
  nos triggers de signup); papel vive em `profiles` + `is_admin()`.
  **Tensão registrada, NÃO alterada nesta passada:** a baseline exige
  `aal2` nas políticas de tabelas sensíveis, mas o MFA do admin é
  opcional por decisão do Manoel (ver `src/lib/mfa.ts`: sem bloqueio de
  acesso para não haver risco de lockout; a cobrança do MFA é processo e
  ele decide se vira obrigatório). Exigir `aal2` no RLS antes de o admin
  estar inscrito no TOTP trancaria o próprio admin para fora — por isso
  a exigência de `aal2` depende de decisão dele (inscrever o MFA e só
  então endurecer as políticas). Item para ele decidir, não exceção.
- **B19 ext. (JWT):** verificado — nenhuma verificação manual de JWT no
  código próprio (sem `jsonwebtoken`/`jose`, sem leitura de `alg`); as
  Edge Functions usam `admin.auth.getUser(token)` (SDK oficial); nenhum
  `getSession()` no servidor. `send-push` só aceita o header
  `Authorization: Bearer <service_role>` conferido no código.
- **B24 (Storage):** **ACHADO E CORRIGIDO (migração 020).** O bucket
  `fotos` é público por desenho (foto de produto), mas a política de
  INSERT aceitava qualquer arquivo de qualquer usuário autenticado — sem
  pasta por dono, sem extensão, sem limite de tipo/tamanho. A 020 aperta:
  INSERT só na pasta do próprio usuário (`storage.foldername(name)`),
  só imagem (`jpg/jpeg/png/webp`) e o bucket ganha `file_size_limit`
  (5 MB) + `allowed_mime_types`. O app não faz upload (fotos são URL
  externa em v1), então nada quebra.
- **B26 (Edge Functions):** verificado — `create-mp-preference`,
  `create-mp-subscription` e `mp-refund` autenticam com `getUser(token)`
  no início e o `user_id` vem do token (nunca do body); o pedido/comércio
  é conferido contra `user.id` antes de qualquer ação. `send-push` só com
  service_role. Webhooks autorizam por HMAC (B27). Não há
  `supabase/config.toml` no repo — o `verify_jwt` é gerenciado no
  dashboard, não verificável por API.
- **B27 (webhook MP):** verificado — manifesto canônico
  `id:{data.id};request-id:{x-request-id};ts:{ts};`, HMAC-SHA256 com o
  segredo do webhook, comparação em tempo constante, sem assinatura
  válida → 401 sem processar nada, falha transitória no MP → 500 (o MP
  reenvia), pagamento reconsultado na API do MP antes de liberar
  qualquer benefício (o status do body nunca é confiável), idempotência
  (não reescreve o mesmo pagamento).
- **B28 (jobs agendados):** não há `pg_cron`/`pg_net`/Database Webhook
  nas migrations. Os dois agendamentos são workflows do GitHub Actions
  (`complaint-defaults`, `cancelamento-automatico`, 1×/hora e a cada
  5 min) que chamam as RPCs de manutenção com a anon key — documentado
  no cabeçalho de cada workflow (funções sem parâmetro, só processam
  item vencido/encalado).
- **B31 (IDs de pagamento):** verificado — **não há SDK Node do Mercado
  Pago no repo** (as Edge Functions usam `fetch` REST direto), então a
  CVE-2026-76842 (SDK ≤ 3.4.0) não se aplica como SDK; a validação
  existe no app: o identificador do webhook vai com
  `encodeURIComponent` na URL e a propriedade é conferida pela assinatura
  HMAC do comerciante antes de resolver; no reembolso o `mp_payment_id`
  vem do banco (gravado a partir da API do MP) e a propriedade do pedido
  é conferida contra `user.id`.
- **A37 (gate de RLS no CI):** **ACHADO E CORRIGIDO.** Não existia gate
  estático no CI — a verificação de RLS vivia só no workflow manual
  `migrate-supabase.yml` (pós-deploy). Criado `scripts/rls-guard.py`
  (stdlib, sem dependência) + job `Gate de RLS (A37)` no CI, que falha
  o PR com os 5 tipos de regressão da baseline. Testado localmente: passa
  nas migrations 001–020 e reprova uma migration sintética com os 4
  tipos de violação (tabela sem RLS, `USING (true)`, DEFINER sem
  search_path, DEFINER sem check e sem REVOKE).

## Catálogo A57–A64 — cobertura por catálogo (elevação 18/12/2026)

Probabilidade baixa nunca exclui ameaça: cada linha tem prevenção,
detecção, teste e evidência, ou N/A por superfície inexistente.

| Item | Aplicação ao Chico Aí | Prevenção / detecção / teste / evidência |
|---|---|---|
| A57 catálogo autoritativo | OWASP Top 10/ASVS/API, CWE, STRIDE sobre PWA + Supabase (Auth/RLS/Edge Functions) + Mercado Pago | Matriz de superfície acima; SAST CodeQL+Semgrep, SCA npm audit/Trivy/Socket, DAST ZAP no Pages, secret scan gitleaks+TruffleHog — workflows em `.github/workflows/` |
| A58 ASVS por risco | L2 (login + dados pessoais) com itens L3 no pagamento (webhook HMAC, idempotência, total no servidor) | RLS por operação, `place_order` server-side, rate limit 014; evidência nas migrations 001–021 e no gate `scripts/rls-guard.py` |
| A59 LLM/agente/MCP | N/A — o app não tem IA própria, agente nem MCP (superfície inexistente) | Se um dia entrar IA, esta linha vira aplicável antes do lançamento |
| A60 KEV ∩ inventário | Dependências npm + Actions | SBOM CycloneDX gerado no CI (`npm sbom`), Dependabot, dependency review, Trivy; match de alerta = correção na mesma passada |
| A61 SLSA/proveniência | Sem release binária pública: o artefato é o site no Pages, build hospedado no Actions a partir da main protegida | SBOM como artefato do CI; Actions pinadas por SHA + `actions.lock` verificado |
| A62 superfícies cloud/mobile | Cloud = Supabase + GitHub Pages; mobile = PWA instalável (sem loja) | RLS/Vault no Supabase; CSP via meta no Pages; manifest/service worker do PWA; sem K8s/IoT/desktop (N/A) |
| A63 humano/social/insider | Admin único com TOTP opcional registrado; comerciante/motoboy aprovados pelo admin | MFA TOTP (`src/lib/mfa.ts`), aprovação manual de cadastros, papel só via `admin_set_role`; voz/rosto nunca autenticam |
| A64 detecção/resposta exercitada | Plano em `docs/INCIDENT-RESPONSE.md`; backup diário com registro na branch `backup-registros` | Uptime horário, ZAP semanal, canário A49, alertas de segurança do GitHub; restore documentado em `docs/backup-registros.md` |

## Matriz de testes A65 (resumo — detalhe em docs/MATRIZ-TESTES.md)

Unidade/componente (vitest+Testing Library), property-based/fuzz
(fast-check nas funções puras e parsers), cobertura com threshold
ratchet, mutação dirigida break 100%, acessibilidade (axe nos 3
viewports), regressão visual com baselines versionadas, performance
budget do dist, console silencioso, SAST/SCA/secret/DAST no CI, gate
de RLS estático. Camadas sem superfície (firmware/HIL, desktop
empacotado, K8s) são N/A justificado na matriz — nunca puladas em
silêncio.

## Canário A49 (tripwire de detecção)

<!-- canário A49 (tripwire de detecção): https://canarytokens.com/feedback/kchppi6hdgaa3wvgkon8zuit4/index.html -->

A URL acima é um canary token único deste repositório: ela nunca deve
ser acessada por nós; se for acessada, o alerta indica leitura dos
arquivos fora do esperado e dispara o plano de incidente.

# Supabase — Chico Aí (free tier)

Back-end **único e obrigatório** do app: Postgres + Auth + Storage +
Edge Functions, tudo no plano gratuito do Supabase (suficiente para uma
cidade de ~7 mil habitantes). Sem este projeto configurado, o app mostra
a tela de "configuração pendente" e não funciona — o back-end faz parte
do app.

## 1. Criar o projeto (grátis)

1. https://supabase.com → New project (região mais próxima: São Paulo,
   se disponível; senão, US East).
2. Anote a **URL** e a **anon key** (Settings → API).

## 2. Aplicar o banco

No SQL Editor do projeto, rode **nesta ordem**:

1. `supabase/migrations/001_init.sql` — tabelas, RLS em tudo, funções
   (`place_order`, `increment_business_counter`, `admin_set_role`,
   `handle_new_user`, triggers anti-escalação e `log_audit`), bucket
   `fotos`.
2. `supabase/migrations/002_perfil_mercadopago.sql` — perfil do usuário
   (telefone + endereço), campos de entrega e Mercado Pago nos comércios
   e pedidos, `place_order` recriada (cartão online + taxa de entrega),
   e as **10 categorias base** (o app nasce vazio de comércios — as
   categorias precisam existir para o cadastro funcionar).
3. `supabase/migrations/003_tracking_notificacoes_entregas.sql` —
   rastreamento em tempo real (`order_status_history`), notificações
   (tabela + trigger em cada mudança de status), entregadores híbridos
   (`couriers`: próprio/pool, aprovação do admin) e entregas
   (`deliveries`, `claim_delivery` atômico), idempotência do pedido e
   bloqueio por assinatura.
4. `supabase/migrations/004_assinatura_servicos_suporte.sql` — GRANTs
   (sem eles o RLS nem é avaliado — o REST devolve 42501), produtos E
   serviços (`tipo`, `duracao_min`, `consumo`), agendamentos
   (`appointments`), assinatura mensal R$ 29 (campos + webhook),
   central de ajuda (`help_articles`, 5 artigos) e suporte
   (`support_tickets` — com `atendido_por` humano/agente_ia, caminho
   aberto para o time de agentes), +10 categorias (20 no total).
5. `supabase/migrations/005_rastreamento_gps.sql` — posição ao vivo do
   entregador (`courier_locations`: só durante a entrega ativa, apagada
   ao fim, LGPD) + Realtime.
6. `supabase/migrations/006_chat_pedido.sql` — chat do pedido
   (`order_messages`: só texto, cliente ↔ comerciante daquele pedido,
   RLS + triggers de validação/antifraude) + notificação `nova_mensagem`.
7. `supabase/migrations/007_reclamacoes_cupons.sql` — reclamações
   (`complaints`: o comerciante decide entre as opções da categoria; se
   não responder em 2h, o padrão automático; reabertura 1×), cupons
   (`coupons`: desconto — nunca retira dinheiro de ninguém) e devolução
   consensual do item (com os dois consentimentos, obrigatória).
8. `supabase/migrations/008_promocoes.sql` — promoções por produto
   (`promotions`: % ou preço fixo, vigência, expiração automática por
   avaliação) + `place_order` v4 (preço promocional + cupom, server-side)
   e `preco_vigente`.
9. `supabase/migrations/009_correcoes_e2e_motoboys.sql` — correções
   encontradas pelo E2E: `place_order` com uma só assinatura (a v3
   ambígua removida — o PostgREST devolvia PGRST203), GRANTs das tabelas
   006/007/008, policy do pool em `deliveries` (o motoboy aprovado vê
   as entregas aguardando aceite), trigger `notify_pool_delivery`
   (notificação `entrega_disponivel` aos motoboys disponíveis) e policy
   `orders_select_courier` (o motoboy lê o pedido da entrega dele —
   endereço para entregar).
10. `supabase/migrations/010_correcoes_recursao_rls_preco.sql` —
    correções do E2E seguinte: `preco_vigente` com a coluna qualificada
    (o nome da saída colidia com a coluna — 42702 — e nenhum pedido era
    criado) e a policy do motoboy em `orders` refeita via função
    `is_order_courier()` SECURITY DEFINER (a policy direta da 009
    causava recursão infinita de RLS, 42P17, em tudo que tocava pedido +
    entrega ao mesmo tempo).
11. `supabase/migrations/011_claim_delivery_deterministico.sql` —
    `claim_delivery` determinístico: sem ORDER BY, com mais de um
    cadastro de entregador aprovado o aceite ia para o entregador
    errado (e o GPS recusava a posição depois); agora vale o cadastro
    mais recente (`order by criado_em desc limit 1` — ver item 12: a
    coluna certa é `created_at`).
12. `supabase/migrations/012_claim_delivery_created_at.sql` —
    correção da 011: `couriers` usa `created_at`, não `criado_em` — a
    011 quebrou todo aceite do pool (400). Agora `order by created_at
    desc, id desc limit 1`.
13. `supabase/migrations/013_limpeza_dados_teste_e2e.sql` — remove os
    5 comércios "Lanchonete E2E" do catálogo ao vivo (lixo das runs do
    E2E) + função `cleanup_e2e_business()` (só admin, só `fonte='e2e'`)
    que o E2E chama ao final de cada run — nenhuma run futura deixa
    lixo no catálogo.
14. `supabase/migrations/014_rate_limit_buckets.sql` — rate limiting
    em nível de aplicação (B8): tabela `rate_limit_buckets` + RPC
    `check_rate_limit()` usada pelas 5 Edge Functions (429 com
    `Retry-After`).
15. `supabase/migrations/015_prevencao_reembolso_codigo.sql` —
    prevenção: estado `reembolsado` no pedido (quando a devolução
    consensual é executada, o pedido vai para `reembolsado` — o registro
    na reclamação continua); código de retirada de 4 dígitos por entrega
    (`deliveries.codigo_retirada`, gerado no banco) + `confirm_pickup` /
    `confirm_delivery` (o servidor confere o código); confirmação de
    recebimento pelo cliente (`confirm_receipt`, registrada no histórico);
    cancelamento automático do pedido não confirmado em 15 min
    (`cancel_unconfirmed_orders`, chamado pelo GitHub Actions a cada
    5 min, com a anon key — sem `service_role`).
16. `supabase/migrations/016_push_subscriptions.sql` — assinaturas de
    Web Push (`push_subscriptions`: uma por aparelho, endpoint único,
    RLS própria ou admin).
17. `supabase/migrations/017_chat_partner.sql` — `chat_partner_id(p_order_id)`:
    devolve a outra parte do chat do pedido (cliente ↔ dono do comércio),
    só para quem é parte do pedido (SECURITY DEFINER; o cliente não vê
    `businesses.owner_id` direto).

Não há seed de comércios: o app nasce vazio e os comércios entram por
cadastro do próprio comerciante, aprovado pelo admin.

## 2.1. Motoboys no app (seção que faltava — implementada 2026-12-06)

O banco já tinha o modelo híbrido (003), mas o app não tinha NENHUMA
tela de motoboy. Agora tem:

- **Cadastro** (`#/entregador`): o motoboy se cadastra (nome, telefone,
  veículo/placa, CNH se aplicável, Pix). Nasce `pendente`; vínculo pool
  (padrão) ou próprio (só um comércio seu).
- **Painel do motoboy** (`#/painel-entregador`): disponibilidade
  (liga/desliga), entregas do pool esperando aceite (botão Aceitar —
  `claim_delivery`), minhas entregas (avançar o status) e envio da
  posição GPS durante a entrega ativa (botão — geolocalização do aparelho).
- **Escolha do comerciante** (painel do comerciante, aba Pedidos): por
  pedido, "entregador próprio" (escolhe um dos dele, aprovados) ou
  "solicitar motoboy do pool" (os motoboys disponíveis são avisados).
  Aba **Entregadores**: quem entrega por ele + como vincular.
- **Admin** (`#/admin`): aprova/rejeita motoboys e vincula um motoboy do
  pool a um comércio (só o admin muda o vínculo).
- **Som de notificações**: quando chega uma notificação (novo pedido,
  `entrega_disponivel`, mudança de status, mensagem, reclamação), o app
  toca um som curto gerado pela Web Audio API (sem arquivo, sem
  copyright) — dois tons: `pedido` (mais marcante) e `suave`. A
  configuração liga/desliga fica em `#/conta` (padrão: ligado). No iOS o
  áudio só toca depois de uma interação do usuário (política do Safari).

## 3. Criar o admin

1. Authentication → Users → Add user (email + senha do admin).
2. Copie o UUID do usuário e rode no SQL Editor:

```sql
select public.admin_set_role('<uuid-do-admin>', 'admin');
```

O papel nasce `morador` para todo mundo (trigger); só o admin muda
papéis — e só por esta função.

## 4. Ligar o app

```bash
cp .env.example .env
# VITE_SUPABASE_URL=https://<seu-projeto>.supabase.co
# VITE_SUPABASE_ANON_KEY=<anon key>   # SÓ a anon key — nunca a service_role!
npm run dev
```

Sem as variáveis, o app mostra a tela de "configuração pendente" (não
há modo local/offline). Com elas, o app usa o Supabase para tudo:
comércios, produtos, pedidos, usuários e favoritos.

## 5. Auth (o que está ligado)

- Email + senha forte (mín. 12 caracteres, letra + número); o cadastro
  pede nome, telefone e endereço de entrega (pré-preenchidos no checkout).
- Confirmação de email (ligada por padrão no Supabase).
- Recuperação de senha por email.
- Edição de perfil (nome, telefone, endereço) na tela da conta.
- **OTP por WhatsApp/telefone: NÃO disponível no free tier** (exige
  Twilio pago). Registrado como limitação honesta em
  `docs/architecture.md`.

## 6. Monetização (config) — assinatura mensal (DECIDIDO)

A tabela `app_config` tem a chave `monetizacao`. O modelo DECIDIDO pelo
Manoel (06/12/2026) é a **assinatura mensal de R$ 29, com cobrança
automática e recorrente** (Mercado Pago Assinaturas). A migration 004 já
deixa o valor certo:

```json
{ "tipo": "assinatura_mensal", "valor_mensal_centavos": 2900, "comissao_percentual": 0, "pix_admin": null, "mp_preapproval_plan_id": null }
```

- `valor_mensal_centavos`: 2900 = R$ 29/mês (ajustável aqui, sem código).
- `mp_preapproval_plan_id`: o plano do Mercado Pago (preapproval_plan),
  criado uma vez pela Edge Function `create-mp-subscription` e gravado
  aqui (as próximas assinaturas reutilizam o mesmo plano).
- O comerciante autoriza UMA VEZ (cartão ou Pix Automático) e o valor é
  debitado todo mês. Se o pagamento falhar, `plano_status` vira
  `inadimplente` e o `place_order` bloqueia os pedidos automaticamente
  até regularizar. Cancelamento → `cancelado`.
- Só o admin escreve. O fluxo completo está na §8 (assinatura) e no
  `supabase/SCHEMA.md`.

## 7. Storage

Bucket `fotos` (público para leitura; escrita só do dono do comércio
ou admin). Em v1 o app não faz upload — as fotos de produto usam URL
externa. O bucket está pronto para quando o upload entrar.

## 8. Mercado Pago — cartão online (por comerciante)

O cartão online usa o Checkout Pro do Mercado Pago, **com a conta de
cada comerciante** (não uma conta única do app). O fluxo completo:

1. O comerciante cadastra no app (cadastro ou painel): a **chave pública**
   do Mercado Pago dele e a **taxa (%) da conta dele** ("Seu negócio >
   Custos" no Mercado Pago).
2. O **admin** guarda os segredos no **Vault do Supabase** — o access
   token e o segredo do webhook do comerciante. O segredo NUNCA vai para
   o cliente nem para o código:

```sql
-- Access token do Mercado Pago do comerciante (Settings → API → Access token)
select vault.create_secret(
  '<access-token-do-comerciante>',
  'mp_access_token',
  'Access token do Mercado Pago — <nome do comércio>'
);
-- Anote o UUID retornado.

-- Segredo do webhook (Mercado Pago → Seu negócio → Configurações → Webhooks)
select vault.create_secret(
  '<webhook-secret-do-comerciante>',
  'mp_webhook_secret',
  'Segredo do webhook do Mercado Pago — <nome do comércio>'
);
-- Anote o UUID retornado.
```

3. O admin vincula os segredos ao comércio (só o admin pode — o
   comerciante não consegue definir estes campos, por trigger):

```sql
update public.businesses
set mp_access_token_vault_id = '<uuid-do-access-token>',
    mp_webhook_secret_vault_id = '<uuid-do-webhook-secret>'
where id = '<id-do-comercio>';
```

4. O comerciante ativa o cartão online no painel (aba "Pagamentos e
   entrega"). O cartão só aparece no checkout quando tudo está
   configurado: chave pública + taxa + access token + ativo. Sem o
   segredo do webhook, o pagamento por cartão não é confirmado
   automaticamente (o painel avisa).

5. Publique as Edge Functions e configure os segredos delas:

```bash
supabase link --project-ref <ref-do-projeto>
supabase secrets set SUPABASE_URL=https://<seu-projeto>.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=<service_role key>
supabase functions deploy create-mp-preference
supabase functions deploy mp-webhook
supabase functions deploy mp-refund
```

**O que cada função faz:**

- `create-mp-preference`: recebe `{ order_id, origin }` do app (com o
  JWT do usuário), valida que o pedido é do chamador, está `enviado` e
  é `cartao_online`, lê o access token do Vault com service_role, cria
  a order no Mercado Pago (Orders API; itens do snapshot do pedido + taxa de
  entrega como item, total = total do banco) e devolve o `init_point`
  (checkout_url da order). Idempotente: se o pedido já tem order,
  devolve a mesma. Rate limiting: 10/min por usuário.
- `mp-webhook`: recebe a notificação do Mercado Pago, valida a
  assinatura (`x-signature`, HMAC-SHA256) contra os segredos de todos
  os comércios com MP ativo, busca o pagamento na API do MP com o
  access token do dono e atualiza o pedido (`mp_payment_id`,
  `mp_status`; aprovado → status `confirmado`). Idempotente.
  Rate limiting: 120/min por IP remetente. Allowlist de IP opcional
  (`MP_WEBHOOK_IP_ALLOWLIST` — só configure com faixa confirmada; sem
  ela, o HMAC é a validação de origem).
- `mp-refund`: executa o reembolso consensual no Mercado Pago
  (`POST /v1/payments/{id}/refunds`, valor parcial = o item). Recebe
  `{ complaint_id }` (JWT do dono do comércio ou admin) e SÓ executa
  com os dois consentimentos registrados (`devolucao_status='pendente'`,
  `devolucao_forma='mp_estorno'`). Idempotente (refund_id gravado +
  `X-Idempotency-Key` por reclamação). O pedido vai para `reembolsado`
  quando ainda está `em_disputa`. Rate limiting: 5/min por usuário.
  Deploy igual ao das outras funções (mesmos segredos
  `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` — o access token do MP é
  o do comerciante, lido do Vault).

**Taxa:** a taxa que vale é a da conta do comerciante. Tabela publicada
do Checkout (dez/2026): cartão à vista 4,98% (na hora), 4,48% (14 dias)
ou 2,95% (30 dias); Pix 0,99%. O cliente paga o mesmo total — a taxa é
descontada do que o comércio recebe e aparece explícita no checkout.

**Sem conta/chave do comerciante, o cartão online fica indisponível**
para aquele comércio (o cliente paga por Pix ou na entrega) — a
integração está pronta e documentada; falta só cada comerciante ter a
conta do Mercado Pago e o admin guardar os segredos no Vault.

## 9. Assinatura mensal do comerciante (Mercado Pago Assinaturas)

A assinatura é o que o comerciante paga ao Chico Aí (R$ 29/mês, cobrança
automática). Diferente do cartão online (§8), aqui a conta do Mercado
Pago é a da **Armadaine** (quem recebe é o Manoel) — e quem paga é o
comerciante. O fluxo:

1. O comerciante clica em "Assinar" no app → `create-mp-subscription`
   cria o plano (preapproval_plan, R$ 29/mês — uma vez, reutilizado) e a
   assinatura (preapproval, `pending`, com `external_reference` = id do
   comércio) e devolve o `init_point`.
2. O comerciante autoriza no Mercado Pago (cartão ou Pix Automático).
3. O `mp-subscription-webhook` recebe a autorização e os pagamentos
   mensais e atualiza `plano_status`/`plano_ate` (ativo/inadimplente/
   cancelado). Pagamento recusado → `inadimplente` (pedidos bloqueados
   automaticamente). Cada evento fica em `subscription_events`.

Segredos das funções de assinatura (a conta é a da Armadaine):

```bash
supabase secrets set MP_ACCESS_TOKEN=<access-token-da-armadaine> \
  MP_WEBHOOK_SECRET=<segredo-do-webhook-da-armadaine>
supabase functions deploy create-mp-subscription
supabase functions deploy mp-subscription-webhook
```

- `MP_ACCESS_TOKEN`: access token da conta Mercado Pago da Armadaine
  (a conta que RECEBE a assinatura). Nunca vai para o cliente.
- `MP_WEBHOOK_SECRET`: segredo do webhook da Armadaine (Mercado Pago →
  Seu negócio → Configurações → Webhooks) — valida a assinatura
  HMAC-SHA256 das notificações de assinatura.
- O `notification_url` da assinatura é
  `https://<seu-projeto>.supabase.co/functions/v1/mp-subscription-webhook`
  (configurar no webhook da conta da Armadaine, tópicos
  `subscription_preapproval` e `subscription_authorized_payment`).

**Sem o MP_ACCESS_TOKEN da Armadaine, a assinatura não pode ser criada**
(o comerciante fica no `trial` de 30 dias) — a integração está pronta e
documentada; falta só a credencial da Armadaine nos segredos.

## 10. Login com Google (OAuth) — além do e-mail/senha

O login tem DUAS opções lado a lado (nenhuma some — o usuário escolhe):

1. **E-mail + senha** (sempre existe): cadastro completo (nome, e-mail,
   telefone, endereço), senha forte (mín. 12 caracteres, letra + número),
   recuperação de senha por e-mail. É a opção principal.
2. **Continuar com Google** (OAuth 2.0 — alternativa adicional): um toque,
   sem senha para lembrar (no Android a conta Google já está no aparelho).
   O usuário autoriza no Google; nenhuma senha é compartilhada com o app;
   o Supabase gerencia os tokens. O perfil é criado pelo mesmo trigger
   (`handle_new_user`, papel `morador` por padrão) — a mesma arquitetura
   segura (RLS, sessão com expiração, proteção contra força bruta).
3. **Link por e-mail** (sem senha): o usuário recebe um link e entra com
   um toque (terceira alternativa, também no Supabase Auth).

**Para ativar o Google (passo no navegador — credencial do Google):**

1. Google Cloud Console (console.cloud.google.com, conta da Armadaine) →
   APIs e serviços → Credenciais → Criar credencial → ID do cliente OAuth
   → Aplicativo da Web. Nome: "Chico Aí".
   - Origens JavaScript autorizadas: `https://cwxqpvwrzsqqgekzwkwl.supabase.co`
   - URIs de redirecionamento autorizados:
     `https://cwxqpvwrzsqqgekzwkwl.supabase.co/auth/v1/callback`
   - Anote o **ID do cliente** e o **segredo do cliente**. (Gratuito.)
2. Supabase (painel do projeto) → Authentication → Providers → Google →
   habilitar e colar o ID + o segredo do cliente.
3. Supabase → Authentication → URL Configuration → Site URL:
   `https://manoelvictord.github.io/chico-ai/` (e o mesmo em Redirect URLs).
4. Pronto — o botão "Continuar com Google" na tela de login passa a
   funcionar. Sem o provedor habilitado, o botão mostra a mensagem
   "O login com Google ainda não está ativado" e o e-mail/senha continua
   funcionando (o app não quebra).

**PWA (híbrido — Android + iOS + desktop, um só código):** o app é um PWA
(`vite-plugin-pwa`, manifesto + service worker, `display: standalone`,
ícones 192/512 + maskable, `apple-touch-icon` para o iOS). Instalável no
Chrome (Android) e no Safari (iOS, "Adicionar à Tela de Início"), responsivo
(`viewport` com `viewport-fit=cover`), e o login funciona nos navegadores
móveis dos dois sistemas (o Auth é o mesmo — Supabase — em todos). A
instalação em aparelho real (Android Chrome + iOS Safari) é um teste manual
a confirmar no aparelho (o manifesto + o service worker já estão validados
no build).

## 11. Backup por exportação periódica (gratuito — PITR é pago)

O PITR não existe no Free. A alternativa é a exportação diária com
`pg_dump`, automatizada pelo workflow `.github/workflows/backup-export.yml`
(todo dia, 03:00 UTC; também manual). O workflow exporta os schemas
`public` + `auth`, guarda o artefato 7 dias e registra cada run em
`docs/backup-registros.md` (RPO 24 h, RTO ~1 h, procedimento de restore
passo a passo). O restore ainda NÃO foi testado contra o banco real (sem
segundo projeto) — ver `docs/backup-registros.md`.

Segredos do workflow: só `SUPABASE_DB_PASSWORD` (GitHub Secret, já
existente — o mesmo do workflow de migração). O dump contém dados reais —
o artefato só é acessível a quem tem acesso ao repo e some após 7 dias.


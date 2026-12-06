# Arquitetura — Chico Aí

> PWA + Supabase (Postgres + Auth + Storage + Realtime + Edge Functions) +
> GitHub Pages. Custo zero. Uma cidade (Francisco Dumont/MG).

## Visão geral

```
┌─────────────────────────────────────────────────────────────┐
│  PWA (React + Vite + TypeScript) — GitHub Pages (grátis)     │
│  Hash routing (#/) · PWA instalável (Android + iOS + desktop)│
│  Design system: cores da bandeira de Francisco Dumont         │
│  (azul #007BC1, verde #00913C, branco, dourado #F2B705,       │
│  azul-céu #0BC6F9) · fonte Nunito                            │
└──────────────────────┬──────────────────────────────────────┘
                       │ HTTPS + anon key (RLS protege)
                       ▼
┌─────────────────────────────────────────────────────────────┐
│  Supabase (Free, região sa-east-1 — São Paulo)                │
│  ┌──────────┐ ┌──────┐ ┌─────────┐ ┌──────────┐ ┌────────┐  │
│  │ Postgres │ │ Auth │ │ Storage │ │ Realtime │ │ Edge   │  │
│  │ + RLS    │ │OAuth │ │ (fotos) │ │ (ao vivo)│ │Functions│ │
│  └──────────┘ └──────┘ └─────────┘ └──────────┘ └────────┘  │
│  Vault (segredos do Mercado Pago, por comerciante)            │
└─────────────────────────────────────────────────────────────┘
                       │ Webhook (HMAC-SHA256)
                       ▼
┌─────────────────────────────────────────────────────────────┐
│  Mercado Pago (Checkout Pro + Assinaturas) — por comerciante  │
│  O cliente paga ao comerciante (Pix/MP). A assinatura do      │
│  comerciante (R$ 29/mês) é cobrada para a Armadaine.          │
└─────────────────────────────────────────────────────────────┘
```

## O banco (Postgres + RLS)

- **RLS em TODAS as tabelas**, sem exceção. `anon` só lê o que é público
  (comércios ativos, produtos, categorias, artigos de ajuda). `authenticated`
  só vê/altera os PRÓPRIOS dados. `admin` só via `admin_set_role`.
- **`service_role` NUNCA no cliente** — só nas Edge Functions.
- **Total do pedido calculado no servidor** (`place_order`, SECURITY DEFINER):
  o cliente envia só `product_id + quantidade`; o servidor busca os preços
  (com promoção vigente e cupom validado) e soma. O cliente nunca define o total.
- **Triggers amarram tudo**: mudança de status do pedido → histórico
  (`order_status_history`) + notificações (cliente + comerciante + motoboy);
  entrega → sincroniza o pedido; posição do motoboy → só durante a entrega
  ativa, apagada ao fim (LGPD); reclamação → pedido em disputa → resolução;
  entrega do pool criada → notificação `entrega_disponivel` aos motoboys
  disponíveis (009).
- **Ordem do cadastro de comerciante**: `registrations.business_id`
  referencia `businesses(id)` (FK) — o comércio é criado ANTES do
  registro (`submitMerchantRegistration`, `supabase-repo.ts`); inverter
  a ordem quebra o cadastro (409). Se o registro falhar depois, o
  comércio criado é removido (sem órfão pendente).
- **Motoboys no app** (`src/views/CourierView.tsx` cadastro,
  `src/views/CourierPanelView.tsx` painel, escolha por pedido no
  `MerchantPanelView`, moderação no `AdminView`): o banco já tinha o
  modelo híbrido (003), mas o app não tinha tela nenhuma de motoboy — a
  seção foi implementada 2026-12-06 com a migration 009 (policy do pool
  + notificação + leitura do pedido pelo motoboy).
- **Auditoria append-only** (`audit_log` — quem, o quê, quando; só a lista de
  colunas alteradas, nunca valores) + `complaint_events` (linha do tempo da
  reclamação) + `subscription_events` (cobrança).
- **Migrations idempotentes** (`supabase/migrations/001–017`), aplicadas pelo
  workflow `.github/workflows/migrate-supabase.yml` (manual, via psql no
  pooler). Cada arquivo é transacional (falha desfaz o arquivo inteiro).
  Rollback: restaurar o backup do Supabase (Free tem backup diário) ou
  reverter o arquivo SQL manualmente. Não há "down migration".
- **Prevenção de erros** (015): cancelamento automático do pedido não
  confirmado em 15 min (`cancel_unconfirmed_orders`, chamado pelo GitHub
  Actions a cada 5 min — sem `service_role`, usa a anon key); código de
  retirada de 4 dígitos por entrega (`deliveries.codigo_retirada`, gerado no
  banco); confirmação de recebimento pelo cliente (`confirm_receipt`,
  registrada no histórico); estado `reembolsado` no pedido (quando a
  devolução consensual é executada, o pedido vai para `reembolsado` — o
  registro na reclamação continua, os dois coexistem).
- **Web Push** (016 + `send-push`): assinaturas em `push_subscriptions`
  (uma por aparelho); a Edge Function `send-push` lê as assinaturas do
  usuário da notificação e envia via Web Push (VAPID); o service worker
  (`public/push-sw.js`, importado pelo SW do PWA) mostra a notificação e
  abre `#/pedidos` ao tocar. Android/desktop; iOS só no PWA instalado
  (16.4+) — APNs nativo exige Apple Developer pago e NÃO existe.
- **Chat do pedido** (017): `chat_partner_id(p_order_id)` devolve a outra
  parte do chat (cliente ↔ dono do comércio) — só para quem é parte do
  pedido; o cliente não vê `businesses.owner_id` direto. O app usa para
  enviar mensagens (`order_messages`, Realtime INSERT) sem expor ids.
- **Rate limiting em nível de aplicação** (B8): o Free não tem limitador de
  plataforma nas Edge Functions — o limitador vive no banco (migração 014:
  tabela `rate_limit_buckets` + RPC `check_rate_limit`, janela fixa de
  60 s; excedeu → 429 com `Retry-After`). Limites: preferência 10/min por
  usuário, assinatura 5/min, reembolso 5/min, webhooks 120/min por IP.
- **Backup por exportação periódica** (B12): PITR é pago — o backup gratuito
  é o `pg_dump` diário (`.github/workflows/backup-export.yml`, artefato com
  retenção de 7 dias, registro em `docs/backup-registros.md`). RPO 24 h,
  RTO ~1 h. O restore ainda não foi testado (sem segundo projeto).
- **Limpeza de dados de teste** (migração 013): remove os 5 comércios
  "Lanchonete E2E" do catálogo ao vivo + a função `cleanup_e2e_business()`
  (só admin, só `fonte='e2e'`) que o E2E chama ao final de cada run — nenhuma
  run futura deixa lixo no catálogo.

## Tabelas (resumo)

| Grupo | Tabelas |
|---|---|
| Identidade | `profiles` (role morador/comerciante/admin), `app_config` |
| Catálogo | `categories` (20), `businesses`, `products` (produto/serviço), `offers`, `promotions`, `favorites` |
| Pedido | `orders` (com `cupom_codigo`, `desconto_centavos`, `idempotencia_key`, `mp_*`), `order_status_history`, `deliveries`, `couriers`, `courier_locations`, `appointments` |
| Comunicação | `notifications`, `order_messages` (chat do pedido), `push_subscriptions` (assinaturas Web Push por aparelho, 016) |
| Reclamação | `complaints`, `complaint_events`, `coupons` |
| Assinatura | `subscription_events` (em `businesses`: `plano_status`, `plano_ate`, `mp_preapproval_id`) |
| Suporte | `help_articles` (5), `support_tickets` |
| Auditoria | `audit_log`, `registrations`, `events` |
| Segurança | `rate_limit_buckets` (rate limiting das Edge Functions, 014) |

O ERD completo (Mermaid) e o detalhe de cada tabela estão em
`supabase/SCHEMA.md`.

## Edge Functions (`supabase/functions/`)

| Função | O que faz |
|---|---|
| `create-mp-preference` | Cria a order de checkout do Mercado Pago — Orders API (cartão online). Lê o access token do comerciante no Vault (service_role). Idempotente (devolve a order existente). Retry com backoff. CORS restrito à origem do app. Rate limiting: 10/min por usuário. |
| `mp-webhook` | Recebe as notificações do MP, valida o `x-signature` (HMAC-SHA256) contra os segredos de todos os comércios, busca o pagamento (retry), atualiza o pedido. Idempotente. Erro transitório → HTTP 500 (o MP reenvia); permanente → 200. Rate limiting: 120/min por IP. Allowlist de IP opcional (`MP_WEBHOOK_IP_ALLOWLIST`). |
| `create-mp-subscription` | Cria a assinatura mensal (R$ 29) — o plano (1×) + a preapproval do comerciante (init_point para ele autorizar: cartão ou Pix Automático). Idempotente. Rate limiting: 5/min por usuário. |
| `mp-subscription-webhook` | Recebe as notificações de assinatura do MP (valida HMAC), atualiza `plano_status`/`plano_ate` do comércio e registra em `subscription_events`. Rate limiting: 120/min por IP. Allowlist de IP opcional (`MP_SUBSCRIPTION_WEBHOOK_IP_ALLOWLIST`). |
| `mp-refund` | Executa o reembolso consensual no MP (`POST /v1/payments/{id}/refunds`, valor parcial = o item). Só com os dois consentimentos registrados na reclamação (`devolucao_status='pendente'`, `devolucao_forma='mp_estorno'`); só o dono do comércio ou admin. Idempotente em duas camadas (refund_id gravado + `X-Idempotency-Key` por reclamação). O pedido vai para `reembolsado` quando ainda está `em_disputa`. Rate limiting: 5/min por usuário. |
| `send-push` | Envia Web Push (grátis) para Android/desktop. Recebe o Database Webhook de `notifications` INSERT (ou `{notification_id}`), carrega a notificação do banco (fonte da verdade), busca as assinaturas do usuário em `push_subscriptions` e envia via Web Push (VAPID). Assinaturas expiradas (404/410) são apagadas. Exige `Authorization: Bearer <service_role>` — nunca chamada pelo cliente direto. Deploy pendente (navegador) + segredos `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`. |

**Rate limiting (todas as 5):** em nível de aplicação, no banco (migração
014 — `rate_limit_buckets` + `check_rate_limit`); o Free não tem limitador
de plataforma. **Allowlist de IP:** só nos 2 webhooks e só se a variável de
ambiente estiver configurada; as funções chamadas pelo app não podem ter
allowlist (o cliente chama de qualquer IP). **Deploy (pendente):** precisa
da `service_role key` (painel Supabase → Settings → API) e de um access
token do Supabase (`sbp_`, Account → Access Tokens) — ou deploy pelo
painel. Ver `supabase/README.md` §9. **Authorization-then-capture
(avaliado 2026-12-06):** NÃO viável no Checkout Pro atual (preferência) —
o modelo em vigor continua sendo captura na aprovação + cupom/crédito se o
pedido já pago for cancelado. Ver `docs/seguranca.md` (subitem Pagamentos).

## Realtime (ao vivo)

Tabelas publicadas no `supabase_realtime`: `orders`, `order_status_history`,
`notifications`, `deliveries`, `appointments`, `support_tickets`,
`courier_locations`, `order_messages`, `complaints`, `coupons`,
`promotions`. O app assina as notificações do usuário (INSERT) — e toca o
som de notificação (ver `src/utils/som-notificacao.ts`).

## GitHub Actions (gratuitos)

| Workflow | Quando |
|---|---|
| `ci.yml` | Em todo push/PR (testes, lint, build). |
| `pages.yml` | Deploy do PWA no GitHub Pages (injeta `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` dos Secrets). |
| `migrate-supabase.yml` | Manual (`workflow_dispatch`, opcional `admin_uuid` para o bootstrap do primeiro admin). Aplica 001–017 + verifica (RLS, políticas, categorias, funções, bucket, GRANTs, Realtime). |
| `cancelamento-automatico.yml` | A cada 5 min (cron) + manual. Chama `cancel_unconfirmed_orders()` via RPC com a anon key (sem `service_role`) — cancela pedidos `enviado` sem confirmação há mais de 15 min e avisa o cliente. |
| `backup-export.yml` | Todo dia, 03:00 UTC (cron) + manual. Exporta o banco com `pg_dump` (schemas `public` + `auth`), guarda o artefato 7 dias e registra em `docs/backup-registros.md`. RPO 24 h, RTO ~1 h. |
| `complaint-defaults.yml` | 1×/hora (cron) — chama `apply_complaint_defaults()` (reclamações sem resposta em 2h recebem a opção padrão). |

## Amarração (como tudo se liga)

```
cadastro → comerciante (pendente) → admin aprova → catálogo (produto/serviço)
→ promoção/cupom → pedido (place_order: total no servidor) → pagamento
(Pix/MP) → entrega (própria ou pool) → GPS ao vivo → status → notificações
+ som → chat (pedido) / WhatsApp → reclamação → comerciante decide →
cupom/crédito/reenvio/cancelamento (ou padrão em 2h) → devolução consensual
(só com os dois consentimentos) → assinatura (R$ 29/mês, automática).
```

Nada de dado órfão, nada de fluxo desconectado. Cada mudança de status
dispara a notificação certa; cada pedido tem comerciante, cliente,
entregador e pagamento ligados; cada entrega tem pedido e entregador ligados.

## Telas do app (implementadas 2026-12-06)

| Tela | Arquivo | O que faz |
|---|---|---|
| Detalhe do pedido | `src/views/OrdersView.tsx` (OrderDetail) | Linha do tempo (`order_status_history`), mapa com a moto, chat em tempo real (Realtime INSERT em `order_messages` + UPDATE em `orders`), WhatsApp do pedido (`waLinkPedido`) + Ligar, código de retirada, confirmação de recebimento, reclamações. |
| Ajuda e suporte | `src/views/HelpView.tsx` (`#/ajuda`) | Artigos de `help_articles` + abertura de ticket (`support_tickets`, canal app/whatsapp/email) + meus tickets com resposta. Atendimento humano em v1. |
| Meus cupons | `src/views/CouponsView.tsx` (`#/meus-cupons`) | Cupons do cliente (valor, validade, uso); o cupom é digitado no carrinho e validado no servidor (`place_order`). |
| Promoções (comerciante) | `MerchantPanelView` (aba Promoções) | Criar/gerenciar promoções (% ou preço fixo, início/fim, limite opcional); preço promocional com o original riscado no catálogo (`BusinessView`) e na página de ofertas (`OffersView`, `listActivePromotions`). |
| Reclamações (comerciante) | `MerchantPanelView` (aba Reclamações) | Responder com as opções pré-definidas da categoria (`complaint_options`), ver o cupom gerado, confirmar a devolução executada (`confirmRefundSent` → pedido `reembolsado`). |
| Cupons (comerciante) | `MerchantPanelView` (aba Cupons) | Cupons emitidos + custo real (descontos já concedidos nos pedidos). |
| MFA do admin | `AdminView` (MfaSection) + `src/lib/mfa.ts` | Inscrição TOTP com QR (pacote `qrcode`) + código de 6 dígitos; sem SMS; sem bloqueio de acesso (aviso quando não ativado). |
| Push na conta | `AuthView` (ProfileEditor) | Ativar/desativar notificações Web Push neste aparelho (`src/lib/push.ts`). |

**Senha (baseline B1):** mínimo de 12 caracteres, com letra e número —
validado no cadastro e na troca de senha (`src/api/auth.ts`,
`validatePassword`); o login existente não quebra. **Cores da bandeira:**
azul #007BC1 é a cor primária visível (cabeçalho, botões, destaques) —
os tokens vivem em `src/design-tokens.css` e o primário em `src/index.css`
(`--primary`). O layout NÃO foi redesenhado (aguarda as diretrizes visuais
do Manoel) — só as cores aplicadas e os defeitos corrigidos (ícones com
tamanho global `.icon`, rodapé com `safe-area`, spinner no carregamento
em vez do flash de "Configuração pendente").

## Mapa (rastreamento — implementado 2026-12-06)

OpenStreetMap + Leaflet (gratuitos, sem chave de API) no detalhe do pedido
(`src/components/OrderMap.tsx`): o ícone da moto se move na tela durante a
entrega ativa (posição de `courier_locations`, buscada a cada 10 s; o ponto
verde é o comércio, quando tem coordenada). Nunca Google Maps (pago). LGPD:
o mapa só monta durante a entrega ativa — sem posição, mostra o status
textual. O marcador é um `divIcon` com SVG inline (o ícone padrão do
Leaflet quebra no empacotamento do Vite por depender de imagens externas).
A CSP do `index.html` libera `tile.openstreetmap.org` (img-src).

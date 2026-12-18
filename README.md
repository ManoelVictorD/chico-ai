# Chico Aí — Comércio de Francisco Dumont/MG

> **Todos os comércios de Francisco Dumont num só lugar — e dá para pedir.**
> Marketplace aberto (tipo iFood, adaptado a cidade pequena): qualquer
> comerciante se cadastra, monta o catálogo e recebe pedidos por **Pix**,
> **cartão online (Mercado Pago)** ou **na entrega**. PWA leve,
> mobile-first, online, sem app de loja. O app nasce **vazio** — os
> comércios entram por cadastro do próprio comerciante (aprovado pelo
> admin). Nada é mapeado ou inserido pela equipe do app.

![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)
![CI](https://github.com/ManoelVictorD/chico-ai/actions/workflows/ci.yml/badge.svg)

## O que é

Francisco Dumont/MG tem cerca de **7.000 habitantes** (ver nota sobre a
população abaixo), comércio concentrado no Centro (Av. Odilon Loures +
Praça da Matriz) e internet boa — as pessoas usam muitos aplicativos. O
WhatsApp é o canal universal de contato. O Chico Aí nasce para esse
contexto:

- **Morador:** busca por categoria, vê contato/endereço/horário, liga ou
  chama no WhatsApp, favorita, **pede pelo app** (catálogo + carrinho +
  Pix, cartão online ou pagamento na entrega). Pedir exige conta
  (nome, e-mail, telefone e endereço de entrega — como no iFood).
  Acompanha o pedido no detalhe (`#/pedidos`): linha do tempo, mapa com a
  moto durante a entrega, chat com o comércio, código de retirada de 4
  dígitos, confirmação de recebimento e reclamações (com foto, reabertura
  única e aceite da devolução). Vê os cupons dele (`#/meus-cupons`) e
  pede ajuda (`#/ajuda`: artigos + tickets).
- **Comerciante:** cadastra o negócio **sem CNPJ** (CNPJ é opcional),
  monta o catálogo de produtos, publica ofertas e promoções (desconto % ou
  preço fixo, com início/fim e limite), acompanha pedidos e muda
  o status (enviado → confirmado → preparando → a caminho → entregue),
  configura Pix, entrega/retirada e Mercado Pago no painel. Por pedido,
  escolhe quem entrega: o entregador próprio dele ou um motoboy do pool.
  Responde reclamações (opções pré-definidas, cupom gerado, devolução
  consensual) e vê os cupons que emitiu e o custo deles.
- **Motoboy/entregador:** se cadastra no app (`#/entregador`), é aprovado
  pelo admin e entrega pelo pool (aceita as entregas disponíveis) ou como
  entregador próprio de um comércio — com painel próprio
  (`#/painel-entregador`), disponibilidade liga/desliga e GPS ao vivo
  durante a entrega. Confirma a retirada e a entrega com o código de 4
  dígitos do pedido.
- **Admin:** aprova cadastros (comerciantes E motoboys), vincula motoboys
  do pool aos comércios, acompanha métricas e a monetização. Protege a
  conta com verificação em duas etapas (TOTP, `#/admin`).

O app começa vazio: o primeiro comércio aparece quando o primeiro
comerciante se cadastra e o admin aprova. O cadastro é aberto — qualquer
tipo de comércio pode entrar (categorias abertas; o comerciante pode
sugerir um tipo novo, que vira categoria).

## População — divergência registrada

- **Censo 2022 (IBGE):** 4.503 habitantes.
- **Estimativa local atual (Manoel, morador da cidade):** cerca de **7.000**.

O app usa **~7.000 como referência de mercado** (é o número que o Manoel,
que é de lá, afirma). A divergência está registrada aqui e na
documentação do estudo (`~/workspace/francisco-dumont/` no workspace do
projeto) — não é erro de digitação: o Censo contou 4.503, a cidade hoje
tem mais gente (a estimativa local considera moradores que o Censo não
captou). Se o IBGE publicar revisão, atualize este README.

## Pagamentos

| Forma | Como funciona | Custo |
|---|---|---|
| **Pix** (principal) | O comerciante cadastra a chave Pix; o app gera o código **copia-e-cola (BR Code/EMV, com CRC16)** com o valor exato do pedido. O morador copia, paga no app do banco, avisa no WhatsApp. | Zero por transação |
| **Cartão online (Mercado Pago)** | O comerciante cadastra a chave pública do Mercado Pago e a taxa da conta dele; o admin guarda o access token no Vault do Supabase. No checkout, o cliente é redirecionado ao Mercado Pago e paga lá (o app nunca vê o cartão). O webhook confirma o pagamento e o pedido vira "confirmado". | Taxa do Mercado Pago, descontada do que o comércio recebe — **explícita no checkout** (ex.: 4,98% na hora, 4,48% em 14 dias, 2,95% em 30 dias — tabela publicada dez/2026; a taxa que vale é a da conta do comerciante). O cliente paga o mesmo total. |
| **Dinheiro na entrega** | Pago ao receber. | Zero |
| **Cartão na entrega** | Pago ao receber (maquininha do comerciante). | Zero para o app |

O cartão online só aparece para o comércio que configurou o Mercado Pago
(chave pública + taxa + access token no Vault + ativo). Sem isso, o
cliente paga por Pix ou na entrega. **O total do pedido é sempre
calculado no servidor (função `place_order` — preços do banco + taxa de
entrega do comércio) — nunca aceito do cliente.**

## Monetização (decidida — assinatura mensal, automática)

O app **não é gratuito**: o Manoel cobra **R$ 29/mês por comerciante**
(assinatura mensal — o valor pode ser ajustado depois, mas a modalidade é
essa). A cobrança é **AUTOMÁTICA e RECORRENTE** (Mercado Pago Assinaturas /
Pix Automático — o comerciante autoriza UMA vez; o valor é debitado todo mês).
Se o pagamento falhar, o acesso é suspenso AUTOMATICAMENTE
(`plano_status = 'inadimplente'` → o `place_order` bloqueia novos pedidos
até regularizar). Nada de Pix manual. O pagamento do cliente vai direto ao
comerciante (Pix/MP); a remuneração do Manoel (Armadaine) é separada e
automática. Detalhes em `docs/regras-de-negocio.md` §2.

| Tipo | Como funciona |
|---|---|
| `assinatura_mensal` | **Ativo (decidido).** Comerciante paga R$ 29/mês via MP Assinaturas; o `plano_status`/`plano_ate` é atualizado pelo webhook de assinatura. |
| `a_definir` | Sem cobrança (estado inicial, antes da decisão). Comissões registradas em 0. |
| `comissao_por_pedido` | Não usado (o modelo decidido é a assinatura). O app retém um percentual de cada pedido; o valor fica registrado no pedido para o acerto. A comissão é calculada sobre o subtotal dos itens (a taxa de entrega não entra). |

## Documentação (tudo no repositório)

| Documento | Conteúdo |
|---|---|
| `docs/arquitetura.md` | Arquitetura (PWA + Supabase + Edge Functions + GitHub Pages), banco, Edge Functions, Realtime, GitHub Actions, amarração. |
| `docs/regras-de-negocio.md` | TODAS as regras de negócio (monetização, todos os comércios, catálogo, entrega híbrida, promoções, cupons, reclamações, devolução consensual, comunicação, GPS, login, ajuda/suporte, design, custo zero). |
| `docs/seguranca.md` | Segurança (baseline §2, RLS, Vault, HMAC, LGPD, auditoria) + o subitem "Pagamentos (Mercado Pago)". |
| `docs/fluxos.md` | Os fluxos principais passo a passo (cadastro, pedido, pagamento, entrega, reclamação, cupom, assinatura, chat). |
| `docs/custo-zero.md` | Cada API/serviço usado e a confirmação de que é gratuito (com o limite). |
| `docs/escala.md` | A infraestrutura Free e a confirmação de que aguenta a demanda inicial. |
| `supabase/README.md` | Guia de setup do Supabase (migrations, Edge Functions, MP, admin). |
| `supabase/SCHEMA.md` | O schema do banco (ERD, tabelas, funções, fluxos). |

A documentação é parte da entrega — se uma regra mudar, a doc muda junto.

## Custo: zero

| Recurso | Serviço | Plano |
|---|---|---|
| Banco + Auth + Storage + Edge Functions | Supabase | Free tier (suficiente para ~7 mil hab.) |
| Hospedagem | GitHub Pages (atual) ou Netlify/Vercel | Gratuito |
| PWA | vite-plugin-pwa | — |
| Pagamentos | Pix (BR Code gerado no app) + Mercado Pago (Checkout Pro, sem mensalidade) | Zero por transação no Pix; taxa do MP só sobre o cartão online |

Nenhum serviço pago. Se algum recurso não couber no free tier, o README
e a arquitetura registram a limitação e a alternativa gratuita (ver
"Limitações honestas do free tier" em `docs/architecture.md`).

## Segurança (todas as camadas)

O app guarda dados de pessoas — segurança é critério prioritário, não
opcional. Camadas implementadas (detalhe em `docs/seguranca.md`):

- **Supabase (free tier):** Postgres + Auth + Storage + Edge Functions.
- **RLS em TODAS as tabelas** — nenhuma tabela sem RLS (`supabase/migrations/001–017`).
- **Auth:** email + senha forte (mín. 12 caracteres, letra + número) + Google
  OAuth 2.0 + link por e-mail; perfil com nome, telefone e endereço de entrega
  (editável na conta); papel (`morador`/`comerciante`/`admin`) definido por
  trigger, nunca pelo usuário; anti-escalação por trigger. 2FA por SMS
  removido (decisão do Manoel — custo + suporte); TOTP implementado para o
  admin (`#/admin` → verificação em duas etapas, com QR). MFA sem bloqueio
  de acesso (aviso quando não ativado).
- **Prevenção:** pedido sem confirmação em 15 min é cancelado
  automaticamente; código de retirada de 4 dígitos por entrega (o servidor
  confere na retirada e na entrega); confirmação de recebimento pelo
  cliente; estado `reembolsado` no pedido quando a devolução consensual é
  executada.
- **Server-side:** total do pedido calculado na função `place_order`
  (SECURITY DEFINER, `search_path` fixo); promoção e cupom validados no
  servidor; devolução consensual com valor server-side; nenhuma validação
  confia no cliente; CHECK constraints; queries parametrizadas.
- **Mercado Pago:** o access token e o segredo do webhook ficam no **Vault
  do Supabase** (só a Edge Function, com service_role, lê); a chave
  pública é pública por desenho; o comerciante não pode definir o Vault
  (trigger); o webhook valida a assinatura HMAC (x-signature) do
  pagamento; o app nunca vê número de cartão (o pagamento acontece na
  página do Mercado Pago); idempotência no webhook e na preferência.
- **XSS/CSRF/headers:** CSP (meta no `index.html` + headers completos no
  `netlify.toml`), HSTS, X-Content-Type-Options, Referrer-Policy;
  sessão por token no header (sem cookie de auth → sem CSRF por cookie);
  React escapa a saída por padrão.
- **Segredos:** só em variáveis de ambiente; o cliente usa **só a anon
  key + RLS**; a `service_role` key **nunca** vai para o cliente.
- **Audit logging:** trigger `log_audit` (quem, o quê, quando — só nomes
  de colunas, nunca valores/sensíveis) + `order_status_history` +
  `subscription_events` + `complaint_events`.
- **LGPD:** minimização de dados, consentimento no cadastro, direito a
  apagar/exportar, política de privacidade no app (`#/privacidade`); a
  posição do motoboy é só durante a entrega ativa e é apagada ao fim.
- **CI:** `npm audit --audit-level=high` bloqueante + Gitleaks + Trivy.

**O que NÃO foi possível no free tier:** OTP por WhatsApp/telefone
(exige Twilio pago — o Supabase Auth gratuito só faz email); rate
limiting dedicado de API (existe o limite do plano free do Supabase);
headers completos de segurança no GitHub Pages (só via meta CSP — use
Netlify/Vercel para os headers de servidor); PITR (é Pro). Detalhes em
`docs/seguranca.md` e `docs/custo-zero.md`.

## Como rodar (5 minutos)

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest (51 testes)
npm run typecheck  # tsc
npm run lint       # eslint
npm run build      # build de produção + PWA
```

O Supabase é **obrigatório** — sem ele o app mostra a tela de
"configuração pendente" e não funciona (não há modo offline nem local).
Para ligar o back-end:

1. Crie um projeto gratuito em https://supabase.com.
2. No SQL Editor (ou pelo workflow `.github/workflows/migrate-supabase.yml`),
   rode as migrations `supabase/migrations/001` a `017` (na ordem).
3. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e
   `VITE_SUPABASE_ANON_KEY` (**só a anon key**).
4. Crie o usuário admin e rode `select public.admin_set_role('<uuid>', 'admin');`
   no SQL Editor (o `uuid` aparece em Authentication → Users) — ou dispare o
   workflow de migração com o `admin_uuid` (ele confirma o e-mail e promove).
5. Para o cartão online, publique as Edge Functions e configure os
   segredos do Mercado Pago no Vault (guia completo em
   `supabase/README.md` — seção "Mercado Pago").
6. Detalhes em `supabase/README.md`.

## Estrutura

```
src/
  lib/        tipos, horas, busca, contatos, dinheiro, Pix, carrinho, config,
              supabase, mercadopago (taxa, checkout, retorno), push (Web Push),
              mfa (TOTP do admin)
  api/        validation (zod) · repository (contrato) · supabase-repo
              (Postgres+RLS) · auth (Supabase Auth) · directory (fachada)
  views/      telas: Home, Categoria, Comércio, Ofertas, Favoritos, Carrinho,
              Pedidos (detalhe + chat + mapa + reclamações), Comerciante,
              Painel (produtos, pedidos, ofertas, promoções, reclamações,
              cupons, pagamentos, entregadores), Admin (moderação + MFA),
              Conta (perfil + senha + push), Privacidade, Ajuda, Meus cupons,
              Entregador, Painel do motoboy
  components/ UI + ícones SVG (sem emoji, sem fonte de ícones) + OrderMap
              (Leaflet + OpenStreetMap)
  utils/      som-notificacao (Web Audio API — som de notificações)
supabase/
  migrations/001_init.sql            RLS + funções (place_order, audit, contadores)
  migrations/002_perfil_mercadopago.sql  perfil (telefone/endereço) + Mercado Pago
              + taxa de entrega + categorias base (10)
  migrations/003_tracking_notificacoes_entregas.sql  tracking, notificações,
              entregas híbridas, idempotência, cidade
  migrations/004_assinatura_servicos_suporte.sql  GRANTs, produtos/serviços,
              agendamentos, assinatura R$ 29, ajuda/suporte, +10 categorias
  migrations/005_rastreamento_gps.sql  posição do motoboy (só na entrega ativa)
  migrations/006_chat_pedido.sql  chat do pedido (cliente ↔ comerciante)
  migrations/007_reclamacoes_cupons.sql  reclamações, cupons, devolução consensual
  migrations/008_promocoes.sql  promoções + place_order com promoção e cupom
  migrations/009–012  correções E2E (motoboys, RLS, preço, claim_delivery)
  migrations/013_limpeza_dados_teste_e2e.sql  remove os comércios de teste do E2E
  migrations/014_rate_limit_buckets.sql  rate limiting das Edge Functions (B8)
  migrations/015_prevencao_reembolso_codigo.sql  cancelamento 15 min, código de
              retirada, confirmação de recebimento, estado `reembolsado`
  migrations/016_push_subscriptions.sql  assinaturas Web Push
  migrations/017_chat_partner.sql  outra parte do chat do pedido
  functions/create-mp-preference/     checkout do Mercado Pago (Edge Function)
  functions/mp-webhook/               confirmação do pagamento (Edge Function)
  functions/create-mp-subscription/   assinatura mensal (Edge Function)
  functions/mp-subscription-webhook/  confirmação da assinatura (Edge Function)
  functions/mp-refund/                reembolso consensual (Edge Function)
  functions/send-push/                envio de Web Push (Edge Function)
docs/
  arquitetura.md · regras-de-negocio.md · seguranca.md · fluxos.md ·
  custo-zero.md · escala.md
```

## Lançamento (o app nasce vazio)

Não há mapeamento nem seed de comércios: o app abre vazio e cresce com
o cadastro dos próprios comerciantes. Para lançar na cidade:

1. Ligar o back-end (Supabase) e publicar o PWA.
2. Convidar os primeiros comerciantes a se cadastrarem (o cadastro leva
   2 minutos, sem CNPJ) e aprovar os cadastros no admin.
3. Testar o pedido de ponta a ponta com um comerciante real (Pix +
   cartão online + entrega) e a instalação do PWA num celular Android
   comum da cidade (4G, aparelho simples).

## Licença

MIT — ver `LICENSE`.

<!-- canário A49 (tripwire de detecção): https://canarytokens.com/feedback/kchppi6hdgaa3wvgkon8zuit4/index.html -->

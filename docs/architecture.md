# Arquitetura — Chico Aí

## Visão geral

PWA mobile-first (React 18 + Vite 6 + TypeScript), **online, com back-end
único: Supabase** (Postgres + Auth + Storage + Edge Functions, free tier).
Sem `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` o app mostra a tela
de "configuração pendente" e não funciona — não há modo local/offline nem
fallback silencioso. O app nasce **vazio** (sem comércios): os comércios
entram por cadastro do próprio comerciante, aprovado pelo admin.

```
┌─────────────────────────────────────────────────────────┐
│  Telas (src/views) — nunca falam com o Supabase         │
│  diretamente; só com a interface DirectoryRepository   │
└──────────────────────┬──────────────────────────────────┘
                       │ repo() — src/api/directory.ts
                       ▼
              SupabaseRepository
              (Postgres + RLS)
              anon key + RLS
                       │
                       ▼
              supabase/migrations/001_init.sql
              supabase/migrations/002_perfil_mercadopago.sql
              (RLS + place_order + audit + Mercado Pago)
```

## Camadas

| Camada | Arquivo(s) | Responsabilidade |
|---|---|---|
| Tipos | `src/lib/types.ts` | Contratos (Business, Product, Order, CartItem…); dinheiro em centavos inteiros |
| Regras | `src/lib/hours.ts`, `search.ts`, `contacts.ts`, `money.ts`, `pix.ts`, `cart.ts`, `config.ts`, `mercadopago.ts` | Horários (com virada de meia-noite), busca sem acento, links wa.me/tel/Maps, centavos, BR Code Pix, carrinho, monetização configurável, taxa e checkout do Mercado Pago |
| Validação | `src/api/validation.ts` | Schemas zod (cadastro, perfil, oferta, produto, configurações de pagamento) — espelham os CHECKs do banco |
| Repositório | `src/api/repository.ts` (contrato), `supabase-repo.ts`, `directory.ts` (fachada) | Uma API para as telas; total do pedido calculado no servidor |
| Auth | `src/api/auth.ts` | Supabase Auth (email+senha forte, perfil com nome/telefone/endereço, recuperação por email); papel vem do perfil, nunca do token |
| Banco remoto | `supabase/migrations/001_init.sql`, `002_perfil_mercadopago.sql` | RLS em tudo + funções SECURITY DEFINER |
| Edge Functions | `supabase/functions/create-mp-preference/`, `mp-webhook/` | Checkout do Mercado Pago (service_role + Vault) e confirmação do pagamento (x-signature) |

## Fluxo do pedido (o coração do marketplace)

1. Morador monta o carrinho (um comércio por vez; trocar de comércio
   troca o carrinho, com aviso). O pedido exige conta (login).
2. Checkout: nome e endereço (pré-preenchidos do perfil), entrega ou
   retirada, observação, pagamento (Pix / cartão online / dinheiro /
   cartão na entrega). A taxa de entrega e o pedido mínimo do comércio
   são mostrados; a taxa do Mercado Pago é mostrada quando o cartão
   online é escolhido.
3. `placeOrder` → função `place_order` (SECURITY DEFINER) no servidor:
   valida cada item (existe, é do comércio, está disponível), soma o
   preço **do banco** (o preço que veio no carrinho é ignorado), valida
   o pedido mínimo, soma a taxa de entrega do comércio (lida do banco)
   quando é entrega, calcula a comissão pela config e grava o
   **snapshot** (nome + preço do banco) no pedido; o cliente não tem
   INSERT direto em `orders`.
4. Se Pix: o app gera o código copia-e-cola (BR Code) a partir da
   chave Pix do comerciante + total do pedido; a tela de confirmação
   mostra o código para copiar.
5. Se cartão online: o app chama a Edge Function `create-mp-preference`,
   que cria a preferência no Mercado Pago (com o access token do
   comerciante, lido do Vault) e devolve o `init_point`; o cliente é
   redirecionado ao Mercado Pago e paga lá. O webhook `mp-webhook`
   confirma o pagamento (valida a assinatura) e o pedido vira
   "confirmado".
6. O comerciante vê o pedido no painel e avança o status.

## Cadastro (estilo iFood)

- **Usuário:** nome, e-mail, telefone e endereço de entrega; senha forte
  (mín. 12 caracteres, letra + número); login, recuperação de senha por
  e-mail e edição de perfil na tela da conta. Sem conta, dá para navegar
  no diretório e ver ofertas; pedir, favoritar e gerenciar comércio
  exigem conta.
- **Comerciante:** nome do negócio, categoria (com "outro tipo" que
  sugere/cria categoria), contato/WhatsApp, endereço, horários, chave
  Pix, descrição, foto (URL em v1), CNPJ opcional, entrega/retirada,
  taxa de entrega, pedido mínimo, tempo de preparo e Mercado Pago
  (chave pública + taxa). O cadastro exige conta e nasce `pendente` —
  o admin aprova (ou rejeita com motivo). O comércio fica vinculado ao
  usuário que cadastrou (painel do comerciante).

## Monetização

Config em `src/lib/config.ts` (`MONETIZACAO`) e, no Supabase, em
`app_config` (chave `monetizacao`). Tipos: `a_definir` (padrão),
`assinatura_mensal`, `comissao_por_pedido`. A comissão é calculada no
servidor (`place_order`, sobre o subtotal dos itens — a taxa de entrega
não entra) — nunca no cliente. Valor/tipo são decisão do Manoel.

## Segurança

Ver `docs/THREAT-MODEL.md` e `SECURITY.md`. Resumo: RLS em todas as
tabelas; Auth com papéis por trigger + anti-escalação; total do pedido
no servidor; segredos do Mercado Pago no Vault (só a Edge Function lê);
webhook com validação HMAC; CSP + headers; segredos só em env; audit
logging; CI com auditoria bloqueante (alta/crítica) + Gitleaks + Trivy.

## Limitações honestas do free tier

| Recurso | Situação | Alternativa |
|---|---|---|
| OTP por WhatsApp/telefone | **Não cabe** no free tier (exige Twilio pago) | Auth por email + senha forte; recuperação por email |
| Rate limiting dedicado de API | Sem rate limiter próprio; vale o limite do plano free do Supabase | RLS + validação server-side mitigam abuso; monitorar uso no dashboard |
| Headers de segurança no GitHub Pages | Pages não permite headers de servidor | Meta CSP no `index.html` (presente); para headers completos, hospedar na Netlify (`netlify.toml` incluso) ou Vercel |
| Storage de fotos | Bucket `fotos` criado na migração (free tier: 1 GB) | Suficiente para fotos de produtos da cidade; sem upload em v1 (URL externa) |
| Envio de email transacional | Supabase Auth usa o SMTP próprio (limite do free) | Suficiente para confirmação de conta/recuperação; sem email marketing |

## Decisões

- **Supabase como back-end único, app online:** o back-end faz parte do
  app — sem ele configurado, o app mostra "configuração pendente" em
  vez de fingir que funciona offline. Não há seed nem mapeamento de
  comércios: o app nasce vazio e cresce com o cadastro aberto.
- **Mapa embutido só no detalhe do pedido:** Leaflet + OpenStreetMap
  (grátis, sem chave) com a moto se movendo durante a entrega ativa
  (implementado 2026-12-06 — `src/components/OrderMap.tsx`); link para o
  Google Maps na página do comércio (economiza dados).
- **Sem CNPJ obrigatório:** 89,6% dos autônomos da cidade não têm CNPJ.
- **Dinheiro em centavos inteiros:** nunca float para R$.
- **Hash routing (`#/`):** funciona no GitHub Pages (sem reescrita de
  servidor).
- **Nunito empacotada (@fontsource):** sem CDN de fonte.
- **Ícones SVG inline:** sem fonte de ícones, sem emoji.
- **Mercado Pago por comerciante:** cada comércio usa a própria conta do
  MP (chave pública + taxa configuráveis; access token e segredo do
  webhook no Vault, só o admin configura). A taxa é sempre explícita no
  checkout e é descontada do que o comércio recebe — o cliente paga o
  mesmo total.

## Próximos passos / Roadmap

- [ ] Ligar o back-end (projeto Supabase free) e publicar o PWA.
- [ ] Convidar os primeiros comerciantes a se cadastrarem e aprovar os
      cadastros no admin.
- [ ] Decidir a monetização com o Manoel (tipo + valor) e ligar a cobrança.
- [ ] Upload de foto do produto (Storage `fotos` — bucket já existe).
- [ ] Pedido via WhatsApp como fallback (enviar o resumo do pedido no
      wa.me do comércio) para comerciantes sem o painel aberto.
- [x] Notificação ao comerciante quando chega pedido — in-app + som +
      Web Push gratuito (Edge Function `send-push`, `push_subscriptions`,
      016; deploy pendente — navegador). iOS só no PWA instalado (16.4+).
- [ ] Avaliações de comércios (com moderação).
- [ ] Relatórios para o admin (pedidos por comércio, comissões a receber).
- [ ] Testes E2E do fluxo de pedido (Playwright) + teste de carga no
      Supabase free.
- [ ] OTP por WhatsApp quando houver orçamento (Twilio) — hoje é email.



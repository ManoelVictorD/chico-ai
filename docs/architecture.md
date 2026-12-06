# Arquitetura — Chico Aí

## Visão geral

PWA mobile-first (React 18 + Vite 6 + TypeScript), **local-first com
upgrade para back-end**: sem nenhuma configuração, o app funciona
100% no aparelho (IndexedDB via Dexie, offline, com o seed dos 37
comércios). Com `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`
configurados, o mesmo código passa a usar o Supabase (Postgres + Auth
+ Storage, free tier) — as telas nunca sabem qual back-end está ativo.

```
┌─────────────────────────────────────────────────────────┐
│  Telas (src/views) — nunca falam com Dexie/Supabase    │
│  diretamente; só com a interface DirectoryRepository   │
└──────────────────────┬──────────────────────────────────┘
                       │ repo() — src/api/directory.ts
        ┌──────────────┴──────────────┐
        ▼                             ▼
  LocalRepository              SupabaseRepository
  (Dexie/IndexedDB)            (Postgres + RLS)
  offline, sem conta           anon key + RLS
        │                             │
        ▼                             ▼
  src/db/db.ts                 supabase/migrations/001_init.sql
  (seed local)                 (RLS + place_order + audit)
```

## Camadas

| Camada | Arquivo(s) | Responsabilidade |
|---|---|---|
| Tipos | `src/lib/types.ts` | Contratos (Business, Product, Order, CartItem…); dinheiro em centavos inteiros |
| Regras | `src/lib/hours.ts`, `search.ts`, `contacts.ts`, `money.ts`, `pix.ts`, `cart.ts`, `config.ts` | Horários (com virada de meia-noite), busca sem acento, links wa.me/tel/Maps, centavos, BR Code Pix, carrinho, monetização configurável |
| Validação | `src/api/validation.ts` | Schemas zod (cadastro, oferta, produto) — espelham os CHECKs do banco |
| Repositório | `src/api/repository.ts` (contrato), `local-repo.ts`, `supabase-repo.ts`, `directory.ts` (fachada) | Uma API para as telas; total do pedido calculado no repositório |
| Auth | `src/api/auth.ts` | Supabase Auth (email+senha forte); papel vem do perfil, nunca do token |
| Banco local | `src/db/db.ts` | Dexie v2 (businesses, products, orders, categories, offers, favorites, events, registrations) |
| Banco remoto | `supabase/migrations/001_init.sql`, `supabase/seed.sql` | RLS em tudo + funções SECURITY DEFINER |

## Fluxo do pedido (o coração do marketplace)

1. Morador monta o carrinho (um comércio por vez; trocar de comércio
   troca o carrinho, com aviso).
2. Checkout: nome, entrega/retirada, observação, pagamento
   (Pix / dinheiro / cartão na entrega).
3. `placeOrder`:
   - **Local:** o repositório busca cada produto no banco, valida
     (existe, é do comércio, está disponível) e soma o preço **do
     banco** — o preço que veio no carrinho é ignorado.
   - **Supabase:** a função `place_order` (SECURITY DEFINER) faz o
     mesmo no servidor e grava o **snapshot** (nome + preço do banco)
     no pedido; o cliente não tem INSERT direto em `orders`.
4. Se Pix: o app gera o código copia-e-cola (BR Code) a partir da
   chave Pix do comerciante + total do pedido; a tela de confirmação
   mostra o código para copiar.
5. O comerciante vê o pedido no painel e avança o status.

## Monetização

Config em `src/lib/config.ts` (`MONETIZACAO`) e, no Supabase, em
`app_config` (chave `monetizacao`). Tipos: `a_definir` (padrão),
`assinatura_mensal`, `comissao_por_pedido`. A comissão é calculada no
servidor (`place_order`) ou no repositório local (`comissaoDoPedido`) —
nunca no cliente. Valor/tipo são decisão do Manoel.

## Segurança

Ver `docs/THREAT-MODEL.md` e `SECURITY.md`. Resumo: RLS em todas as
tabelas; Auth com papéis por trigger + anti-escalação; total do pedido
no servidor; CSP + headers; segredos só em env; audit logging; CI com
auditoria bloqueante (alta/crítica) + Gitleaks + Trivy.

## Limitações honestas do free tier

| Recurso | Situação | Alternativa |
|---|---|---|
| OTP por WhatsApp/telefone | **Não cabe** no free tier (exige Twilio pago) | Auth por email + senha forte; recuperação por email |
| Rate limiting dedicado de API | Sem rate limiter próprio; vale o limite do plano free do Supabase | RLS + validação server-side mitigam abuso; monitorar uso no dashboard |
| Headers de segurança no GitHub Pages | Pages não permite headers de servidor | Meta CSP no `index.html` (presente); para headers completos, hospedar na Netlify (`netlify.toml` incluso) ou Vercel |
| Storage de fotos | Bucket `fotos` criado na migração (free tier: 1 GB) | Suficiente para fotos de produtos da cidade; sem upload em v1 (URL externa) |
| Envio de email transacional | Supabase Auth usa o SMTP próprio (limite do free) | Suficiente para confirmação de conta/recuperação; sem email marketing |

## Decisões

- **Local-first, não "Supabase ou nada":** a cidade tem 4G instável;
  o app precisa abrir sem sinal. O Supabase é um upgrade, não um
  pré-requisito.
- **Sem mapa embutido:** link para o Google Maps (economiza dados);
  o mapa pesado mataria o app em 4G.
- **Sem CNPJ obrigatório:** 89,6% dos autônomos da cidade não têm CNPJ.
- **Dinheiro em centavos inteiros:** nunca float para R$.
- **Hash routing (`#/`):** sobrevive ao offline e ao GitHub Pages
  (sem reescrita de servidor).
- **Nunito empacotada (@fontsource):** sem CDN de fonte (offline).
- **Ícones SVG inline:** sem fonte de ícones, sem emoji.

## Próximos passos / Roadmap

- [ ] **Validação em campo** (Centro + Covancas) — obrigatória antes
      de lançar (ver README).
- [ ] Ativar o Supabase (projeto free) e migrar o seed; criar o admin.
- [ ] Decidir a monetização com o Manoel (tipo + valor) e ligar a cobrança.
- [ ] Upload de foto do produto (Storage `fotos` — bucket já existe).
- [ ] Pedido via WhatsApp como fallback (enviar o resumo do pedido no
      wa.me do comércio) para comerciantes sem o painel aberto.
- [ ] Notificação ao comerciante quando chega pedido (em v1, o painel
      mostra; push exige serviço — avaliar OneSignal free tier).
- [ ] Entrega: taxa de entrega configurável por comércio (hoje é
      combinada na observação).
- [ ] Avaliações de comércios (com moderação).
- [ ] Relatórios para o admin (pedidos por comércio, comissões a receber).
- [ ] Testes E2E do fluxo de pedido (Playwright) + teste de carga do
      seed no Supabase free.
- [ ] OTP por WhatsApp quando houver orçamento (Twilio) — hoje é email.

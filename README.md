# Chico Aí — Comércio de Francisco Dumont/MG

> **Todos os comércios de Francisco Dumont num só lugar — e dá para pedir.**
> Marketplace aberto (tipo iFood, adaptado a cidade pequena): qualquer
> comerciante se cadastra, monta o catálogo e recebe pedidos por **Pix** ou
> **na entrega**. PWA leve, mobile-first, offline, sem app de loja.

![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)
![CI](https://github.com/ManoelVictorD/chico-ai/actions/workflows/ci.yml/badge.svg)

## O que é

Francisco Dumont/MG tem cerca de **7.000 habitantes** (ver nota sobre a
população abaixo), comércio concentrado no Centro (Av. Odilon Loures +
Praça da Matriz), internet 4G (5G não existe na cidade) e quase nenhuma
banda larga fixa. O WhatsApp é o canal universal de contato. O Chico Aí
nasce para esse contexto:

- **Morador:** busca por categoria, vê contato/endereço/horário, liga ou
  chama no WhatsApp, favorita, **pede pelo app** (catálogo + carrinho +
  Pix ou pagamento na entrega).
- **Comerciante:** cadastra o negócio **sem CNPJ**, monta o catálogo de
  produtos, publica ofertas, acompanha pedidos e muda o status
  (enviado → confirmado → preparando → a caminho → entregue).
- **Admin:** aprova cadastros, acompanha métricas e a monetização.

O seed inicial são os **37 estabelecimentos reais** levantados em
06/12/2026 (27 verificados + 10 a validar em campo) — o app não nasce
vazio, mas o coração é o cadastro livre: qualquer tipo de comércio pode
entrar (categorias abertas; o comerciante pode sugerir um tipo novo).

## População — divergência registrada

- **Censo 2022 (IBGE):** 4.503 habitantes.
- **Estimativa local atual (Manoel, morador da cidade):** cerca de **7.000**.

O app usa **~7.000 como referência de mercado** (é o número que o Manoel,
que é de lá, afirma). A divergência está registrada aqui e na
documentação do estudo (`~/workspace/francisco-dumont/` no workspace do
projeto) — não é erro de digitação: o Censo contou 4.503, a cidade hoje
tem mais gente (a estimativa local considera moradores que o Censo não
captou). Se o IBGE publicar revisão, atualize este README.

## Pagamentos (gratuitos, funcionando)

| Forma | Como funciona | Custo |
|---|---|---|
| **Pix** (principal) | O comerciante cadastra a chave Pix; o app gera o código **copia-e-cola (BR Code/EMV, com CRC16)** com o valor exato do pedido. O morador copia, paga no app do banco, avisa no WhatsApp. | Zero por transação |
| **Dinheiro na entrega** | Pago ao receber. | Zero |
| **Cartão na entrega** | Pago ao receber (maquininha do comerciante). | Zero para o app |

Não há gateway de cartão no app em v1: o caminho gratuito (Pix + na
entrega) cobre a cidade. Se um dia fizer sentido um gateway (ex.: Mercado
Pago, sem mensalidade), ele entra como opção — com a taxa por transação
sempre explícita. **O total do pedido é sempre calculado no servidor
(função `place_order`) ou no repositório local a partir dos preços do
banco — nunca aceito do cliente.**

## Monetização (configurável — o Manoel decide)

O app **não é gratuito**: o Manoel cobra, mas **barato**. O mecanismo está
implementado e é **configurável** (`src/lib/config.ts` → `MONETIZACAO`;
no Supabase, `app_config` → chave `monetizacao`). Nenhum preço foi
definido pelo agente — nasce como **`a_definir` (cobrança desligada)**.

| Tipo | Como funciona |
|---|---|
| `a_definir` | Sem cobrança (padrão inicial). Comissões registradas em 0. |
| `assinatura_mensal` | Comerciante paga um valor mensal via Pix ao admin; o admin ativa o plano (`plano_status` / `plano_ate`). |
| `comissao_por_pedido` | O app retém um percentual de cada pedido; o valor fica registrado no pedido para o acerto (repasse manual, via Pix, em v1). |

Troque `tipo` e os valores quando o Manoel decidir. O valor/tipo é
decisão dele — nunca do código sozinho.

## Custo: zero

| Recurso | Serviço | Plano |
|---|---|---|
| Banco + Auth + Storage | Supabase | Free tier (suficiente para ~7 mil hab.) |
| Hospedagem | GitHub Pages (atual) ou Netlify/Vercel | Gratuito |
| PWA | vite-plugin-pwa | — |
| Pagamentos | Pix (BR Code gerado no app) | Zero por transação |

Nenhum serviço pago. Se algum recurso não couber no free tier, o README
e a arquitetura registram a limitação e a alternativa gratuita (ver
"Limitações honestas do free tier" em `docs/architecture.md`).

## Segurança (todas as camadas)

O app guarda dados de pessoas — segurança é critério prioritário, não
opcional. Camadas implementadas (detalhe em `docs/THREAT-MODEL.md` e
`SECURITY.md`):

- **Supabase (free tier):** Postgres + Auth + Storage.
- **RLS em TODAS as tabelas** — nenhuma tabela sem RLS (`supabase/migrations/001_init.sql`).
- **Auth:** email + senha forte (mín. 8 caracteres, letra + número); papel
  (`morador`/`comerciante`/`admin`) definido por trigger, nunca pelo
  usuário; anti-escalação por trigger.
- **Server-side:** total do pedido calculado na função `place_order`
  (SECURITY DEFINER, `search_path` fixo); nenhuma validação confia no
  cliente; CHECK constraints; queries parametrizadas.
- **XSS/CSRF/headers:** CSP (meta no `index.html` + headers completos no
  `netlify.toml`), HSTS, X-Content-Type-Options, Referrer-Policy;
  sessão por token no header (sem cookie de auth → sem CSRF por cookie);
  React escapa a saída por padrão.
- **Segredos:** só em variáveis de ambiente; o cliente usa **só a anon
  key + RLS**; a `service_role` key **nunca** vai para o cliente.
- **Audit logging:** trigger `log_audit` (quem, o quê, quando — só nomes
  de colunas, nunca valores/sensíveis).
- **LGPD:** minimização de dados, consentimento no cadastro, direito a
  apagar/exportar, política de privacidade no app (`#/privacidade`).
- **CI:** `npm audit --audit-level=high` bloqueante + Gitleaks + Trivy.

**O que NÃO foi possível no free tier:** OTP por WhatsApp/telefone
(exige Twilio pago — o Supabase Auth gratuito só faz email); rate
limiting dedicado de API (existe o limite do plano free do Supabase);
headers completos de segurança no GitHub Pages (só via meta CSP — use
Netlify/Vercel para os headers de servidor). Detalhes em
`docs/architecture.md`.

## Como rodar (5 minutos)

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest (43 testes)
npm run typecheck  # tsc
npm run lint       # eslint
npm run build      # build de produção + PWA
```

Sem nenhuma configuração o app abre em **modo local** (IndexedDB no
aparelho, offline, com o seed dos 37 comércios). Para o back-end:

1. Crie um projeto gratuito em https://supabase.com.
2. No SQL Editor, rode `supabase/migrations/001_init.sql` e depois
   `supabase/seed.sql`.
3. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e
   `VITE_SUPABASE_ANON_KEY` (**só a anon key**).
4. Crie o usuário admin e rode `select public.admin_set_role('<uuid>', 'admin');`
   no SQL Editor (o `uuid` aparece em Authentication → Users).
5. Detalhes em `supabase/README.md`.

## Estrutura

```
src/
  lib/        tipos, horas, busca, contatos, dinheiro, Pix, carrinho, config, supabase
  api/        validation (zod) · repository (contrato) · local-repo (Dexie)
              supabase-repo (Postgres+RLS) · auth (Supabase Auth) · directory (fachada)
  db/         Dexie (banco local + seed)
  data/       seed (37 comércios) + eventos da cidade
  views/      telas: Home, Categoria, Comércio, Ofertas, Favoritos, Carrinho,
              Pedidos, Comerciante, Painel, Admin, Conta, Privacidade
  components/ UI + ícones SVG (sem emoji, sem fonte de ícones)
supabase/
  migrations/001_init.sql   RLS + funções (place_order, audit, contadores)
  seed.sql                  10 categorias + 37 comércios + 3 eventos
docs/
  architecture.md  ·  THREAT-MODEL.md
```

## Validação em campo (obrigatória antes de lançar)

Antes de divulgar o app na cidade, caminhar o **Centro + Covancas**
e confirmar:

1. Os 10 comércios **pendentes** (só nome em base de CNPJ — endereço e
   telefone a confirmar).
2. As 3 divergências do levantamento: endereço da Farmácia do
   Trabalhador (R. Candico Lapa no Maps × Praça Dona Carlota, 144 nas
   redes); se "Rede Inova Drogarias" é unidade distinta da DrogaCenter;
   categoria da Barbearia Fonseca no Maps.
3. Comércios sem presença digital (açougue, material de construção,
   oficina, lotérica, sorveteria, papelaria, loja de roupa) — o app
   resolve esse gap, mas precisa da visita para cadastrar.
4. Testar o pedido de ponta a ponta com um comerciante real (Pix +
   entrega) e a instalação do PWA num celular Android comum da cidade
   (4G, aparelho simples).

## Licença

MIT — ver `LICENSE`.

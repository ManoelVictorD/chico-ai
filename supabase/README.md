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

Não há seed de comércios: o app nasce vazio e os comércios entram por
cadastro do próprio comerciante, aprovado pelo admin.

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

- Email + senha forte (mín. 8 caracteres, letra + número); o cadastro
  pede nome, telefone e endereço de entrega (pré-preenchidos no checkout).
- Confirmação de email (ligada por padrão no Supabase).
- Recuperação de senha por email.
- Edição de perfil (nome, telefone, endereço) na tela da conta.
- **OTP por WhatsApp/telefone: NÃO disponível no free tier** (exige
  Twilio pago). Registrado como limitação honesta em
  `docs/architecture.md`.

## 6. Monetização (config)

A tabela `app_config` nasce com a chave `monetizacao`:

```json
{ "tipo": "a_definir", "valor_mensal_centavos": null, "comissao_percentual": null, "pix_chave_admin": null }
```

Só o admin escreve. Para ligar a cobrança (decisão do Manoel):

```sql
update public.app_config
set value = '{"tipo":"comissao_por_pedido","valor_mensal_centavos":null,"comissao_percentual":5,"pix_chave_admin":null}'::jsonb
where key = 'monetizacao';
```

Ou `assinatura_mensal` com `valor_mensal_centavos` (ex.: 1990 = R$ 19,90)
e a `pix_chave_admin` para receber.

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
```

**O que cada função faz:**

- `create-mp-preference`: recebe `{ order_id, origin }` do app (com o
  JWT do usuário), valida que o pedido é do chamador, está `enviado` e
  é `cartao_online`, lê o access token do Vault com service_role, cria
  a preferência no Mercado Pago (itens do snapshot do pedido + taxa de
  entrega como item, total = total do banco) e devolve o `init_point`.
  Idempotente: se o pedido já tem preferência, devolve a mesma.
- `mp-webhook`: recebe a notificação do Mercado Pago, valida a
  assinatura (`x-signature`, HMAC-SHA256) contra os segredos de todos
  os comércios com MP ativo, busca o pagamento na API do MP com o
  access token do dono e atualiza o pedido (`mp_payment_id`,
  `mp_status`; aprovado → status `confirmado`). Idempotente.

**Taxa:** a taxa que vale é a da conta do comerciante. Tabela publicada
do Checkout (dez/2026): cartão à vista 4,98% (na hora), 4,48% (14 dias)
ou 2,95% (30 dias); Pix 0,99%. O cliente paga o mesmo total — a taxa é
descontada do que o comércio recebe e aparece explícita no checkout.

**Sem conta/chave do comerciante, o cartão online fica indisponível**
para aquele comércio (o cliente paga por Pix ou na entrega) — a
integração está pronta e documentada; falta só cada comerciante ter a
conta do Mercado Pago e o admin guardar os segredos no Vault.

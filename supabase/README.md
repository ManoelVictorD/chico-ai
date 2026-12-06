# Supabase — Chico Aí (free tier)

Back-end de produção do app: Postgres + Auth + Storage, tudo no plano
gratuito do Supabase (suficiente para uma cidade de ~7 mil habitantes).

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
2. `supabase/seed.sql` — 10 categorias + 37 comércios (27 ativos, 10
   pendentes) + 3 eventos. Gerado por `scripts/seed-supabase.py`.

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

Sem as variáveis, o app funciona em **modo local** (IndexedDB, offline).
Com elas, usa o Supabase. O rodapé do app mostra o modo atual.

## 5. Auth (o que está ligado)

- Email + senha (confirmação de email ligada por padrão no Supabase).
- Recuperação de senha por email.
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

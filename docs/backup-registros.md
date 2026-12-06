# Backup e restore — Chico Aí (exportação periódica, gratuita)

> PITR é pago (plano Pro) e NÃO existe no Free. A alternativa gratuita é a
> exportação periódica com `pg_dump`, automatizada pelo workflow
> `.github/workflows/backup-export.yml` (todo dia, 03:00 UTC). Este arquivo
> é o registro de cada exportação + o procedimento de restore.

## RPO / RTO da alternativa

| Item | Valor |
|---|---|
| RPO (quanto se pode perder) | **24 horas** — um backup por dia; no pior caso, perde-se o dia. |
| RTO (quanto demora para voltar) | **~1 hora** para restaurar o schema `public` num projeto vazio (o banco é pequeno). |
| Retenção do artefato | **7 dias** no GitHub Actions (depois some — baixe antes se precisar guardar mais). |
| O que o backup cobre | Schemas `public` + `auth` (dados + estrutura). Não cobre: Storage (bucket `fotos` — só URLs no banco), secrets do Vault, configurações do painel. |
| O que NÃO é | Não é PITR: não há volta a um ponto exato no tempo — só ao último backup diário. |

## Procedimento de restore (passo a passo testável)

Pré-requisitos: `postgresql-client` instalado (`psql` + `pg_restore`) e
acesso ao banco de destino (um projeto Supabase vazio, de homologação —
NUNCA restaurar por cima do banco de produção sem o Manoel aprovar).

1. Baixe o artefato do run (`backup-YYYY-MM-DD.dump`) em Actions →
   Backup do banco → run da data → Artifacts.
2. Restaure num banco VAZIO:
   ```bash
   export PGSSLMODE=require
   pg_restore -d postgres --no-owner --no-privileges \
     -h <pooler-do-projeto-de-destino> -p 5432 \
     -U postgres.<ref-destino> backup-YYYY-MM-DD.dump
   ```
   (A senha do banco de destino vai por `PGPASSWORD` — nunca no comando
   nem no log.)
3. Confira: número de tabelas em `public` (esperado: 25 + `rate_limit_buckets`),
   categorias (20), e um `select count(*)` em `businesses`/`orders` batendo
   com o dia do backup.
4. Só então aponte o app para o banco restaurado (trocar `VITE_SUPABASE_URL`
   + `VITE_SUPABASE_ANON_KEY` nos Secrets) — e re-rodar o workflow de
   migração para garantir que o schema está no último nível.

Atenção: o schema `auth` restaurado traz os usuários (e-mails + hashes),
mas o GoTrue do projeto de destino pode exigir ajustes (instance_id,
providers) — o restore do `auth` é o ponto mais sensível do procedimento
e é o primeiro a ser validado no teste de restore.

## Status do teste de restore

**NÃO TESTADO contra o banco real.** Não há um segundo projeto Supabase
nem acesso à senha do banco fora do GitHub Secrets para rodar o restore
de teste — registrado com honestidade, sem maquiar. O primeiro restore de
teste deve ser feito quando houver um projeto de homologação (o teste
valida o procedimento acima de ponta a ponta e atualiza esta seção com
data + resultado).

## Registro das exportações

| Data (UTC) | Resultado | Tamanho | sha256 (início) | Run |
|---|---|---|---|---|
| — | — | — | — | Nenhuma exportação executada ainda — o workflow entra no ar com este commit; o primeiro run (agendado ou manual) preenche esta tabela. |
| 2026-12-06 | sucesso | 321833 bytes | `b14202f511f83d69560cdba50fb1a79b811aa4e61d2aaaa7e69e8338d8cd2af3` | [run](https://github.com/ManoelVictorD/chico-ai/actions/runs/47695175467) |

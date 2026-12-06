# THREAT-MODEL — Chico Aí

Modelo de ameaças do marketplace. Ativos: dados dos comércios
(públicos), dados dos moradores que pedem (nome, endereço de entrega),
contas (email + senha), pedidos e comissões. O app guarda dados de
pessoas — nenhuma brecha é aceitável.

## Superfície de ataque

| Vetor | Mitigação implementada |
|---|---|
| Cliente adulterando o total do pedido | Total calculado no servidor (`place_order`) ou no repositório local a partir dos preços do banco; o preço do cliente é ignorado. Teste: `tests/local-repo.test.ts` ("ignora o preço do cliente"). |
| Cliente criando pedido em comércio de outro / produto indisponível | `place_order` valida business_id, disponibilidade e existência de cada item; rejeita. Teste cobre. |
| Escalação de privilégio (virar admin / ativar o próprio comércio / mudar o próprio plano) | Trigger `prevent_business_privilege_escalation` + `prevent_role_escalation` no banco; papel definido por trigger no signup (sempre `morador`); só admin muda papel via `admin_set_role`. |
| Leitura de dados de outros usuários | RLS em **todas** as tabelas: morador lê só comércios ativos, ofertas e produtos de comércios ativos; pedidos só o cliente, o dono do comércio e o admin; favoritos só o próprio usuário. |
| Vazamento de segredo | Só a anon key no cliente (pública por desenho); `service_role` nunca entra no código nem no `.env` do front; `.env` no `.gitignore`; Gitleaks no CI. |
| XSS (dado de comerciante renderizado no app) | React escapa a saída por padrão; CSP (`default-src 'self'`, sem scripts inline); sem `dangerouslySetInnerHTML` em lugar nenhum. |
| CSRF | Auth por token no header `Authorization` (sem cookie de auth); `form-action 'self'` no CSP. |
| Injeção de SQL | Queries parametrizadas / ORM (Supabase JS) no cliente; funções PL/pgSQL com parâmetros; `search_path` fixo nas funções SECURITY DEFINER. |
| Força bruta em login | Supabase Auth tem rate limiting embutido + bloqueio temporário; senha forte obrigatória (mín. 8, letra + número); recuperação por email. |
| Enumeração de contas | Mensagens de erro de auth traduzidas e genéricas (não revelam se o email existe). |
| Dependências vulneráveis | CI bloqueante: `npm audit --audit-level=high` + Trivy + Gitleaks; overrides de segurança (`tinypool 2.2.0` — ver abaixo). |
| Dados sensíveis em logs | `log_audit` grava só nomes de tabelas/colunas e ação — nunca valores; nada de dado pessoal em log de app. |

## Riscos aceitos (registrados, com gatilho de revisita)

| Risco | Por quê aceito | Gatilho de revisita |
|---|---|---|
| GHSA-82fw (MEDIUM, `@vitest/mocker` path traversal, dev-only) | Só afeta o ambiente de dev (vitest); não bloqueia o audit (`--audit-level=high`); o fix exige vitest 4.1.12 (major). Mesmo item aceito em mapa-vivo e repreco-27. | Subir para vitest 4.x quando o ecossistema estabilizar. |
| Sem OTP por WhatsApp | Não cabe no free tier (Twilio pago). Auth por email é suficiente para a escala. | Quando houver orçamento ou demanda real de login por telefone. |
| Sem rate limiting dedicado de API | Plano free do Supabase não inclui rate limiter próprio. RLS + validação server-side mitigam; o volume da cidade (~7 mil hab.) é baixo. | Se o uso crescer ou houver abuso detectado. |
| Headers completos só na Netlify/Vercel | GitHub Pages não permite headers de servidor; a meta CSP cobre o essencial. | Se a hospedagem mudar para Netlify, os headers do `netlify.toml` passam a valer. |
| Contadores (visualizações/cliques) via RPC pública | `increment_business_counter` é chamável por qualquer um — um bot pode inflar os contadores. São métricas de vaidade, não financeiras; o dano é cosmético. | Se virar métrica de cobrança, trocar por contagem server-side com deduplicação. |

## O que NÃO é ameaça (fora de escopo, por desenho)

- O Pix é gerado como código copia-e-cola **do comerciante** — o app
  nunca toca no dinheiro, não guarda chave Pix de morador, não faz
  transferência. Fraude no pagamento é entre o morador e o banco dele.
- O app não processa cartão (só "cartão na entrega", na maquininha do
  comerciante) — sem PCI DSS no escopo.
- Fotos de produtos: em v1, só URL externa; o bucket `fotos` tem
  políticas RLS (dono/admin escrevem, público lê).

## Verificação

- `npm audit --audit-level=high` no CI (bloqueante).
- Gitleaks no CI (bloqueante).
- Trivy (filesystem) no CI.
- Testes de segurança no `tests/local-repo.test.ts` (total do pedido,
  produto de outro comércio, produto indisponível).
- Revisão manual da migração `001_init.sql` a cada mudança de RLS.

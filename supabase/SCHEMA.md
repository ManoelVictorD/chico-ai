# Schema do banco — Chico Aí (Supabase / Postgres)

Back-end único do app: Postgres + Auth + Storage + Edge Functions, no plano
gratuito do Supabase. Este documento é a referência da arquitetura de dados:
tabelas, relacionamentos, fluxos e as regras que amarram tudo.

> Princípios: RLS em TODAS as tabelas; `service_role` NUNCA no cliente;
> total do pedido calculado no servidor; nada de dado órfão; cada mudança de
> status dispara histórico + notificação no banco (não no cliente).
> Alcance: UMA cidade (Francisco Dumont/MG) — o campo `cidade` deixa o
> caminho aberto para uma vizinha no futuro, sem multi-cidade agora.

## Mapa (ERD)

```mermaid
erDiagram
    auth_users ||--|| profiles : "tem"
    profiles ||--o{ favorites : "favorita"
    profiles ||--o{ orders : "faz (cliente)"
    profiles ||--o{ couriers : "é entregador"
    profiles ||--o{ notifications : "recebe"
    categories ||--o{ businesses : "classifica"
    businesses ||--o{ products : "vende"
    businesses ||--o{ offers : "publica"
    businesses ||--o{ orders : "recebe"
    businesses ||--o{ registrations : "origina"
    businesses ||--o{ couriers : "tem entregador próprio"
    businesses ||--o{ deliveries : "entrega"
    businesses ||--o{ notifications : "sobre"
    orders ||--|| deliveries : "tem entrega"
    orders ||--o{ order_status_history : "histórico"
    orders ||--o{ notifications : "sobre"
    couriers ||--o{ deliveries : "entrega"
    app_config ||--o{ orders : "regras (comissão)"
    businesses ||--o{ appointments : "agenda"
    businesses ||--o{ subscription_events : "cobrança"
    profiles ||--o{ appointments : "agenda (cliente)"
    profiles ||--o{ support_tickets : "abre"
    products ||--o{ appointments : "é o serviço"
    deliveries ||--|| courier_locations : "posição ao vivo"
    couriers ||--o{ courier_locations : "envia"
    orders ||--o{ order_messages : "chat do pedido"
    orders ||--o{ complaints : "reclamação"
    businesses ||--o{ complaints : "recebe"
    profiles ||--o{ complaints : "abre (cliente)"
    complaints ||--o{ complaint_events : "histórico"
    complaints ||--o{ coupons : "gera (cupom)"
    profiles ||--o{ coupons : "tem (cliente)"
    businesses ||--o{ coupons : "emite"
    products ||--o{ promotions : "em promoção"
    businesses ||--o{ promotions : "cria"
    orders ||--o{ coupons : "usa (cupom)"
```

> O app é a plataforma de TODOS os comércios da cidade (não só alimentação):
> 20 categorias gerais e extensíveis (alimentação, barbearia, mercado,
> farmácia, serviços, varejo...). O catálogo tem PRODUTOS (físicos, com
> entrega) e SERVIÇOS (com duração e agendamento). A monetização é a
> assinatura mensal de R$ 29 (cobrança automática, Mercado Pago Assinaturas).
> O rastreamento GPS é ao vivo durante a entrega (posição vinculada à
> entrega, apagada quando termina — LGPD). O chat do pedido (cliente ↔
> comerciante) e o WhatsApp são os dois canais de comunicação. As reclamações
> são resolvidas pelo comerciante (opções pré-definidas por categoria) ou pelo
> padrão automático em 2h — nunca pelo Manoel. A resolução é cupom/crédito/
> reenvio/cancelamento sem cobrança — nunca dinheiro sem consentimento
> (com os dois consentimentos, a devolução do valor do item é obrigatória).
>
> Design system: cores da bandeira de Francisco Dumont (tokens em
> `src/design-tokens.css` — azul #007BC1, verde #00913C, branco #FFFFFF,
> dourado #F2B705, azul-céu #0BC6F9; fonte Nunito). A aplicação às telas
> aguarda as diretrizes visuais do Manoel (redesenho).

## Tabelas

### Identidade e papéis

| Tabela | Papel | RLS (resumo) |
|---|---|---|
| `auth.users` (Supabase) | Conta de login (e-mail + senha). | Gerenciado pelo Supabase Auth. |
| `profiles` | Perfil + papel (`morador`/`comerciante`/`admin`) + telefone + endereço + cidade. Criado pelo trigger no signup (sempre `morador`). | Lê o próprio; admin lê todos. Papel só muda via `admin_set_role` (ou bootstrap do 1º admin). |

### Catálogo (o app nasce vazio — sem seed de comércios)

| Tabela | Papel | RLS (resumo) |
|---|---|---|
| `categories` | 20 categorias gerais e extensíveis (a 002 insere 10; a 004, mais 10). Sem elas o cadastro não funciona. Novas entram por INSERT (admin). | Leitura pública; escrita só admin. |
| `businesses` | Comércio: dados, categoria, Pix, horários, entrega/retirada, taxa, pedido mínimo, Mercado Pago (chave pública + taxa + ativo + UUID do segredo no Vault), plano/assinatura (`plano_status`, `plano_ate`, `mp_preapproval_id`, `assinatura_ultimo_pagamento`, `assinatura_proxima_cobranca`), cidade. Nasce `pendente`. | Público lê só `ativo`; dono lê os seus; admin tudo. Ninguém ativa o próprio comércio. |
| `products` | Catálogo do comércio: PRODUTO (`tipo='produto'`) ou SERVIÇO (`tipo='servico'`) — nome, categoria (agrupamento), descrição, preço em centavos, foto, disponível; o serviço tem `duracao_min` e `consumo` (`no_local`/`a_domicilio`/`ambos`). | Público lê os de comércios ativos; escrita só dono/admin. |
| `appointments` | Agendamento de serviço: comércio, cliente, serviço, data/hora, status (`agendado`→`confirmado`→`concluido`/`cancelado`/`falta`), pedido (quando pago no app). | Cliente, comerciante, admin. Só serviço pode ser agendado (trigger). |
| `subscription_events` | Trilha da cobrança (append-only): cada evento da assinatura (criada, pagamento aprovado/recusado, cancelada). | Comerciante (a sua) e admin. Escrita só pelo webhook. |
| `offers` | Ofertas com validade. | Igual a produtos (+ só válidas para o público). |
| `events` | Eventos da cidade. | Leitura pública; escrita só admin. |
| `registrations` | Cadastro de comerciante (pendente → aprovado/rejeitado). | O próprio ou admin; status só admin. |

### Pedidos e acompanhamento

| Tabela | Papel | RLS (resumo) |
|---|---|---|
| `orders` | Pedido: comércio, cliente, itens (snapshot com preço do banco), total (servidor), comissão, pagamento (`pix`/`dinheiro_entrega`/`cartao_entrega`/`cartao_online`), status (`enviado`→`confirmado`→`preparando`→`a_caminho`→`entregue`/`cancelado`/`em_disputa`/`problema_na_entrega`/`reembolsado`), ids do Mercado Pago, `idempotencia_key` (única — retry não duplica), `recebimento_confirmado_em` (confirmação do cliente, 015). | Cliente lê os seus; dono do comércio lê os dele; admin tudo. Sem INSERT direto — só via `place_order`. |
| `order_status_history` | Linha do tempo do pedido (status anterior → novo, ator, timestamp; `detalhe` para eventos sem mudança de status — ex.: recebimento confirmado, 015). Append-only. | Cliente, comerciante, entregador e admin (leitura). Escrita só pelo trigger. |

### Entregas — modelo HÍBRIDO (decisão do Manoel, 06/12/2026)

| Tabela | Papel | RLS (resumo) |
|---|---|---|
| `couriers` | Entregador: usuário, nome, telefone, veículo/placa, CNH, Pix, `business_id` (NULL = pool; preenchido = entregador próprio do comércio), cidade, `status` (`pendente`→`aprovado`/`rejeitado`/`inativo`), `disponivel`. Nasce `pendente` (aprovação do admin). | O próprio, o comerciante (os seus), admin. Status/vínculo só admin. |
| `deliveries` | Entrega: 1 por pedido (`order_id` único), entregador, comércio, `tipo` (`proprio`/`pool`), `status` (`aguardando_entregador`→`aceita`→`retirado`→`a_caminho`→`entregue`/`cancelado`), horários de retirada/entrega, `codigo_retirada` (4 dígitos, gerado no banco — o motoboy confirma a retirada e a entrega com ele, 015). | Entregador, comerciante, cliente e admin. Transições validadas por trigger. |

### Notificações, config e auditoria

| Tabela | Papel | RLS (resumo) |
|---|---|---|
| `notifications` | In-app: destinatário, tipo, título, mensagem, pedido/comércio, `lida`, timestamp. Criada pelo trigger de status. Só `lida` pode mudar (trigger trava o resto). | Só as próprias (ou admin). Escrita só pelo trigger. |
| `push_subscriptions` | Assinaturas de Web Push (016): endpoint único, chaves p256dh/auth, aparelho. A Edge Function `send-push` lê daqui. | Só as próprias (ou admin). |
| `app_config` | Config do app (`monetizacao`: tipo `assinatura_mensal`, `valor_mensal_centavos` 2900 = R$ 29, `mp_preapproval_plan_id` do plano do MP). | Leitura pública; escrita só admin. |
| `favorites` | Favoritos do usuário. | Só os próprios. |
| `audit_log` | Trilha append-only (ator, ação, tabela, linha, colunas alteradas — nunca valores). | Só admin lê. Escrita só pelo trigger. |
| `help_articles` | Central de ajuda / FAQ (título, conteúdo, categoria, ordem, ativo). 5 artigos iniciais (como pedir, como pagar, entrega/retirada, cadastrar comércio, assinatura). | Leitura pública (ativos); escrita só admin. |
| `support_tickets` | Canal de suporte: assunto, mensagem, canal (`app`/`whatsapp`/`email`), status (`aberto`→`em_atendimento`→`resolvido`/`fechado`), `atendido_por` (`humano` hoje; `agente_ia` no futuro) e `agente_id` (o agente que atendeu, quando houver um time de agentes). | O usuário (os seus) e o admin. Resposta só admin. |
| `courier_locations` | Posição AO VIVO do entregador: 1 linha por entrega (a posição atual — não é histórico de trajeto), latitude/longitude, precisão, velocidade, timestamp. Só existe durante a entrega ativa; é apagada quando a entrega termina (trigger). | Só quem está na entrega (cliente, comerciante, motoboy, admin). Nunca pública. |
| `order_messages` | Chat do pedido (cliente ↔ comerciante): remetente, destinatário, conteúdo (só texto, v1), `lido`, timestamp. Append-only (só `lido` pode mudar, pelo destinatário). Notifica o destinatário (`nova_mensagem`). A outra parte é descoberta por `chat_partner_id` (017). | Só as partes do pedido + admin. |
| `complaints` | Reclamação do pedido: categoria, descrição, foto, item, status (`aberta`/`em_analise`/`aguardando_consentimento`/`resolvida`/`reaberta`), `status_anterior`, reaberturas (máx. 1), prazo de resposta (2h), resolução (opção + quem resolveu), cupom gerado, devolução consensual (valor, forma, status, os dois consentimentos). | Cliente, comerciante e admin. Escrita só pelas funções (não direto). |
| `complaint_events` | Linha do tempo da reclamação (aberta, em_analise, resolvida, reaberta, padrao_aplicado, consentimento_*, devolucao_executada). Append-only. | Quem pode ler a reclamação. |
| `coupons` | Cupom de desconto: código único, cliente, comércio (NULL = qualquer um), tipo (`percentual`/`fixo`), valor, validade (30 dias), status (`ativo`/`usado`/`expirado`/`cancelado`), pedido/reclamação de origem. Uso único, validado no servidor. | O cliente (os seus), o comerciante (os que emitiu), admin. Escrita só pelas funções. |
| `promotions` | Promoção de um produto/serviço: tipo (`percentual`/`preco_fixo`), valor, início/fim, limite (quantidade), `usados`, ativo. Expiração automática (a vigência é avaliada no momento do pedido). | Leitura pública (de comércios ativos); escrita só o dono/admin. |

### Storage

| Bucket | Papel |
|---|---|
| `fotos` | Fotos de comércios/produtos E das reclamações (`reclamacoes/<pedido>/<uuid>.ext` — o app sobe a foto da reclamação aqui e guarda a URL pública em `foto_url`). Leitura pública; escrita só autenticado; apagar só dono/admin. |

## Funções (o cérebro — tudo no servidor)

| Função | O que faz | Segurança |
|---|---|---|
| `is_admin()` / `is_business_owner(id)` | Checa papel/vínculo (usadas nas políticas). | `SECURITY DEFINER`, `search_path` fixo. |
| `handle_new_user()` | Cria o perfil no signup (sempre `morador`, com telefone/endereço). | Trigger em `auth.users`. |
| `prevent_role_escalation()` / `prevent_business_privilege_escalation()` / `prevent_courier_privilege_escalation()` | Travam escalação (papel, status/plano/dono, segredo do MP). | Triggers `BEFORE UPDATE`. |
| `admin_set_role(uuid, papel)` | Muda papel (só admin). | Checa `is_admin()`; o 1º admin é bootstrap (trigger desativado e reativado em transação). |
| `place_order(...)` | Cria o pedido: valida itens, preços do banco, total no servidor, comissão, taxa de entrega, pedido mínimo, bloqueio por assinatura irregular, idempotência. | `SECURITY DEFINER`; o cliente nunca escreve em `orders` direto. |
| `increment_business_counter(id, campo)` | Sobe visualizações/cliques (campo validado contra lista fechada). | `SECURITY DEFINER`. |
| `log_audit()` | Registra insert/update/delete (só colunas, nunca valores). | Trigger nas tabelas principais. |
| `handle_order_status_change()` | Status do pedido → histórico + notificações (cliente, comerciante, entregador). | Trigger `AFTER UPDATE OF status` em `orders`. |
| `sync_delivery_to_order()` | Entrega `a_caminho`/`entregue` → pedido acompanha. | Trigger em `deliveries`. |
| `validate_delivery_transition()` / `validate_delivery_creation()` | Máquina de estados da entrega + vínculo entregador↔comércio. | Triggers em `deliveries`. |
| `claim_delivery(id)` | Motoboy do pool aceita a entrega (atômico — trava a linha). | `SECURITY DEFINER`; checa aprovado + disponível. |
| `validate_appointment()` / `validate_appointment_transition()` | O agendamento só vale para um SERVIÇO do comércio e com horário futuro; máquina de estados do agendamento. | Triggers em `appointments`. |
| `validate_courier_location()` / `cleanup_courier_location()` | A posição só pode ser enviada durante a entrega ativa e só pelo entregador designado; quando a entrega termina, a posição é apagada. | Triggers em `courier_locations` / `deliveries`. |
| `prevent_notification_tamper()` | Só `lida` pode mudar numa notificação. | Trigger em `notifications`. |
| `confirm_receipt()` / `confirm_pickup()` / `confirm_delivery()` | Confirmações com trava de quem chama (só o cliente do pedido / só o motoboy da entrega) — retirada e entrega conferem o código de 4 dígitos no servidor. | `SECURITY DEFINER`; registrada no histórico. |
| `cancel_unconfirmed_orders()` | Cancela pedidos `enviado` sem confirmação há mais de 15 min; devolve quantos cancelou. | Chamado pelo GitHub Actions com a anon key (sem parâmetro, sem dado de usuário). |
| `chat_partner_id(p_order_id)` | Devolve a outra parte do chat do pedido (cliente ↔ dono do comércio), só para quem é parte do pedido. | `SECURITY DEFINER`, `search_path` fixo. |

## Edge Functions (supabase/functions/)

| Função | O que faz | Segurança |
|---|---|---|
| `create-mp-preference` | Checkout do cartão online: cria a order do MP (Orders API) com o total DO BANCO; idempotente; retry com backoff; CORS restrito ao app. | Dono do pedido; token do comerciante no Vault (service_role). |
| `mp-webhook` | Confirma o pagamento do pedido (HMAC-SHA256 por comerciante); idempotente; falha transitória → 500 (o MP reenvia); retry com backoff. | Assinatura HMAC por comerciante (Vault). |
| `create-mp-subscription` | Cria a assinatura mensal (plano R$ 29/mês, criado uma vez e reutilizado; preapproval `pending` → init_point para o comerciante autorizar). | Dono do comércio/admin; token da Armadaine em segredo (MP_ACCESS_TOKEN). |
| `mp-subscription-webhook` | Recebe autorização/pagamentos da assinatura e atualiza plano_status/plano_ate (ativo/inadimplente/cancelado); registra em subscription_events; falha transitória → 500. | Assinatura HMAC com o segredo da Armadaine (MP_WEBHOOK_SECRET). |
| `mp-refund` | Executa o reembolso consensual no MP (valor parcial = o item); só com os dois consentimentos; idempotente (refund_id gravado + `X-Idempotency-Key`). | Dono do comércio/admin; token do comerciante no Vault (service_role). |
| `send-push` | Envia Web Push (VAPID) a partir de uma notificação do banco (Database Webhook em `notifications` INSERT); apaga assinaturas expiradas (404/410). | Exige `Authorization: Bearer <service_role>`; segredos VAPID no ambiente. |

## Fluxos (a amarração)

### Pedido (cliente → comerciante)
```
cadastro (Auth + perfil morador)
  → comerciante cadastra comércio (pendente) → admin aprova (ativo)
  → cliente monta o carrinho → place_order (valida, total no servidor, idempotente)
  → pedido 'enviado' → comerciante confirma → 'confirmado' → prepara → 'preparando'
  → entrega (abaixo) → 'a_caminho' → 'entregue' (ou 'cancelado')
  → cada transição grava order_status_history + notifications (trigger)
  → o cliente acompanha em tempo real (Realtime em orders/history/notifications)
```

### Entrega (híbrida)
```
pedido confirmado
  → comerciante escolhe: entregador PRÓPRIO (designa — delivery nasce 'aceita')
    OU solicita do POOL (delivery nasce 'aguardando_entregador')
  → pool: motoboy aprovado + disponível aceita (claim_delivery, atômico)
  → entregador: 'aceita' → 'retirado' → 'a_caminho' → 'entregue'
  → 'a_caminho'/'entregue' sincronizam o pedido (trigger) → tracking + notificação
```

### Pagamento
```
Pix: o app gera o BR Code/CRC16 com a chave do comércio (o pagamento vai
  direto ao comerciante). Na entrega: dinheiro ou cartão na entrega.
Cartão online: place_order (cartao_online) → Edge Function create-mp-preference
  (lê o access token do Vault com service_role, cria a order no MP
  (Orders API), devolve o checkout_url; idempotente) → cliente paga no MP → mp-webhook
  (valida a assinatura HMAC-SHA256 contra o segredo do comerciante no Vault,
  busca o pagamento, atualiza o pedido para 'confirmado'; idempotente).
Nenhum dado de cartão toca o nosso banco — só o PSP (Mercado Pago).
```

### Serviço (agendamento)
```
cliente agenda um SERVIÇO (ex.: corte de cabelo) → appointments
  (serviço + data/hora; o trigger valida que é um serviço do comércio e que
  o horário é futuro) → comerciante confirma → 'confirmado' → o cliente
  comparece (no local) ou recebe (a domicílio) → 'concluido' (ou 'falta').
  Se pago no app, o agendamento vincula o pedido (order_id).
```

### Assinatura do comerciante (monetização — R$ 29/mês, automática)
```
comerciante clica em "Assinar" → create-mp-subscription (cria o plano R$ 29/mês
  uma vez, reutiliza; cria o preapproval 'pending' → init_point)
  → comerciante autoriza no Mercado Pago (cartão ou Pix Automático)
  → mp-subscription-webhook recebe a autorização → plano_status='ativo',
  plano_ate = +30 dias
  → todo mês o Mercado Pago cobra sozinho → webhook recebe o pagamento:
    aprovado → renova (+30 dias); recusado → plano_status='inadimplente'
    (o place_order bloqueia os pedidos automaticamente até regularizar)
  → cancelamento → plano_status='cancelado'.
  Cada evento fica em subscription_events (trilha de auditoria).
```

### Rastreamento em tempo real (GPS/mapa)
```
motoboy aceita a entrega → durante 'aceita'/'retirado'/'a_caminho', o app
  dele envia a posição (geolocation) periodicamente → courier_locations
  (UPSERT por entrega — 1 linha, a posição atual) → Realtime empurra para
  o cliente → o mapa (OpenStreetMap + Leaflet, gratuitos, sem chave) mostra
  o ícone da moto se movendo.
  → entrega 'entregue'/'cancelado' → o trigger APAGA a posição (não fica
  rastro). RLS: só cliente, comerciante, motoboy e admin daquela entrega.
  O mapa em si (tela com Leaflet + ícone da moto) é front-end e entra no
  redesenho do app (após as diretrizes visuais do Manoel) — o back-end
  (posição ao vivo + RLS + Realtime) já está pronto aqui.
```

### Ajuda e suporte
```
dúvida → help_articles (FAQ pública, leitura livre)
problema → support_tickets (o usuário abre; o Manoel responde).
  O ticket tem atendido_por ('humano' / 'agente_ia') e agente_id — o caminho
  está aberto para um time de agentes de IA no futuro (não construído agora).
```

### Monetização (assinatura mensal — R$ 29, cobrança automática)
```
plano_status: trial (30 dias grátis no início) → ativo (assinatura ativa)
  / inadimplente (pagamento falhou — pedidos bloqueados automaticamente)
  / cancelado / isento. plano_ate: vencimento (renovado a cada pagamento).
mp_preapproval_id: a assinatura no Mercado Pago. Valor: R$ 29/mês no
app_config (monetizacao.valor_mensal_centavos = 2900). A cobrança é do
Mercado Pago Assinaturas (preapproval_plan + preapproval); o Pix Automático
é a alternativa avaliada (o MP Assinaturas já cobre cartão e Pix Automático
na autorização — é o caminho implementado).
```

## Realtime (publicação `supabase_realtime`)
`orders`, `order_status_history`, `notifications`, `deliveries`, `appointments`, `support_tickets`, `courier_locations`, `order_messages`, `complaints`, `coupons`, `promotions` (12 tabelas — a 015 adicionou `order_status_history`) — com
`REPLICA IDENTITY FULL` (o Realtime avalia o RLS em UPDATE/DELETE).
O app assina e vê cada mudança na hora (tracking + notificações in-app + agendamentos + tickets + posição do entregador).

## Migrations
| Arquivo | Conteúdo |
|---|---|
| `001_init.sql` | Tabelas base, RLS, funções, triggers, bucket `fotos`. |
| `002_perfil_mercadopago.sql` | Perfil (telefone/endereço), entrega + Mercado Pago, `place_order` v2, 10 categorias. |
| `003_tracking_notificacoes_entregas.sql` | Idempotência, histórico, notificações, entregadores/entregas (híbrido), cidade, assinatura, Realtime. |
| `004_assinatura_servicos_suporte.sql` | GRANTs (correção crítica), produtos/serviços, agendamentos, assinatura (R$ 29), ajuda/suporte, +10 categorias. |
| `005_rastreamento_gps.sql` | Posição ao vivo do entregador (só durante a entrega ativa, apagada ao fim), RLS, Realtime. |
| `006_chat_pedido.sql` | Chat do pedido (cliente ↔ comerciante, só texto, v1), RLS, notificação de mensagem nova, Realtime. |
| `007_reclamacoes_cupons.sql` | Reclamações (opções por categoria, comerciante decide, padrão automático em 2h, reabertura 1×), cupons (uso único, validado no servidor), devolução consensual (os dois consentimentos, obrigatória), estados `em_disputa`/`problema_na_entrega`. |
| `008_promocoes.sql` | Promoções (%, preço fixo, vigência, limite, expiração automática), `preco_vigente`, `place_order` v4 (promoção + cupom no total). |
| `009_correcoes_e2e_motoboys.sql` | Correções do E2E: `place_order` com uma só assinatura (v3 ambígua removida — PGRST203), GRANTs 006/007/008, policy do pool em `deliveries` (motoboy aprovado vê entregas aguardando aceite), trigger `notify_pool_delivery` (`entrega_disponivel`), policy `orders_select_courier` (motoboy lê o pedido da entrega dele). |
| `010_correcoes_recursao_rls_preco.sql` | Correções do E2E: `preco_vigente` com coluna qualificada (42702 — o `place_order` inteiro falhava), função `is_order_courier()` SECURITY DEFINER e policy `orders_select_courier` via ela (a policy direta da 009 causava recursão infinita de RLS, 42P17). |
| `011_claim_delivery_deterministico.sql` | Correção do E2E: `claim_delivery` determinístico — sem ORDER BY, com mais de um cadastro aprovado o aceite ia para o entregador errado (e o GPS recusava a posição depois); agora vale o cadastro mais recente. |
| `012_claim_delivery_created_at.sql` | Correção da 011: ela usava `criado_em`, coluna que NÃO existe em `couriers` (a 003 usa `created_at`) — todo aceite do pool falhava (400). Agora `order by created_at desc, id desc`. |
| `013_limpeza_dados_teste_e2e.sql` | Remove os 5 comércios "Lanchonete E2E" do catálogo ao vivo + `cleanup_e2e_business()` (só admin, só `fonte='e2e'`). |
| `014_rate_limit_buckets.sql` | Rate limiting em nível de aplicação (B8): `rate_limit_buckets` + `check_rate_limit()`. |
| `015_prevencao_reembolso_codigo.sql` | Prevenção: estado `reembolsado` no pedido, código de retirada de 4 dígitos (`deliveries.codigo_retirada`), `confirm_pickup`/`confirm_delivery` (servidor confere o código), `confirm_receipt` (recebimento, registrado no histórico), `cancel_unconfirmed_orders()` (cancela `enviado` sem confirmação há 15 min). |
| `016_push_subscriptions.sql` | Assinaturas de Web Push (`push_subscriptions`). |
| `017_chat_partner.sql` | `chat_partner_id(p_order_id)` — a outra parte do chat do pedido. |

Aplicação: workflow manual `.github/workflows/migrate-supabase.yml`
(`Actions → Migrar Supabase → Run workflow`) ou SQL Editor do painel.
Idempotentes e transacionais (falha no meio desfaz o arquivo inteiro).

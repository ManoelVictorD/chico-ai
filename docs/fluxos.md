# Fluxos — Chico Aí

> Os fluxos principais, passo a passo. Cada passo indica onde acontece
> (app, banco, Edge Function, Mercado Pago) e o que é registrado.

## 1. Cadastro de usuário

1. O morador cria a conta (e-mail + senha forte, ou Google, ou link por e-mail).
2. O Auth cria o usuário; o trigger `handle_new_user` cria o `profiles`
   (role `morador` — nunca definido pelo próprio usuário).
3. Confirmação de e-mail (obrigatória) → o usuário entra.
4. O usuário edita nome/telefone/endereço (só os próprios dados — RLS).

## 2. Cadastro de comerciante (pendente → aprovação)

1. O comerciante preenche o cadastro (nome, categoria, endereço, telefone/
   WhatsApp, Pix, entrega/retirada, taxa, pedido mínimo, MP opcional).
2. O app insere em `registrations` (status `pendente`) E em `businesses`
   (status `pendente`, `plano_status` `trial`) — na mesma chamada.
3. O admin vê a lista de pendentes (`listPendingBusinesses`) e **aprova**
   (`businesses.status = 'ativo'`, `verificado = true`) ou **rejeita**
   (status `inativo` + `registrations` `rejeitado` + `motivo_rejeicao`).
4. Ninguém ativa o próprio comércio (trigger
   `prevent_business_privilege_escalation` — só admin muda `status`/
   `verificado`/`plano`/`owner`).
5. O comércio ativo aparece no catálogo público (anon lê só `ativo`).

## 3. Cadastro de motoboy (pool ou próprio)

1. O motoboy se cadastra **no app** (`#/entregador`: nome, telefone,
   veículo/placa, CNH se aplicável, Pix para recebimento; `business_id`
   NULL = pool, ou o comércio dele — só um comércio seu).
2. Nasce `pendente`; o admin aprova em `#/admin`
   (`status = 'aprovado'`, `disponivel = true`).
3. Ninguém entrega sem aprovação (o mesmo padrão do comerciante).
4. O motoboy aprovado liga a disponibilidade no painel dele
   (`#/painel-entregador`) e passa a ver as entregas do pool esperando
   aceite (e a receber a notificação `entrega_disponivel`).
5. Para virar entregador próprio de um comércio, o admin vincula o
   motoboy do pool ao comércio (também em `#/admin` — só o admin muda o
   vínculo). O comerciante vê os entregadores dele na aba Entregadores
   do painel.

## 4. Catálogo (produto/serviço) + promoção

1. O comerciante cadastra o produto/serviço (nome, descrição, preço em
   centavos, foto, categoria, disponível; serviço: `duracao_min`, `consumo`).
2. O comerciante cria uma promoção (`promotions`): tipo (% ou preço fixo),
   valor, início/fim, limite opcional, ativo. O trigger `validate_promotion`
   valida (preço promocional < preço normal, fim > início, produto do próprio
   comércio).
3. O cliente vê o preço promocional (preço original riscado + selo "Promoção").
   Quando a data de fim chega, o preço volta ao normal sozinho.

## 5. Pedido (com promoção e cupom)

1. O cliente monta o carrinho (só produtos do mesmo comércio) e fecha o pedido
   (pagamento: Pix / dinheiro na entrega / cartão na entrega / cartão online).
   Antes de confirmar, o app revalida os preços no servidor
   (`preco_vigente` por item): se uma promoção expirou entre ver o catálogo
   e fechar o pedido, o carrinho atualiza os preços, avisa explicitamente o
   que mudou e pede uma segunda confirmação — o servidor cobraria o preço
   normal de qualquer jeito. O cliente pode digitar um cupom (o servidor
   valida no `place_order`).
2. O app chama `place_order` (RPC) com `product_id + quantidade` (+ cupom,
   opcional). **O cliente nunca envia o total.**
3. O servidor (`place_order`, SECURITY DEFINER):
   - valida o pagamento, os itens (1–50, quantidade 1–99), o comércio (ativo;
     assinatura regular — `inadimplente`/`cancelado` bloqueia);
   - valida retirada/entrega (o comércio aceita?);
   - para cada item, busca o preço VIGENTE no banco (promocional se houver
     uma promoção ativa e válida, senão o normal) e soma; grava o snapshot
     (nome + preço + `preco_original_centavos` + `promocao_id`);
   - valida o pedido mínimo (sobre o subtotal);
   - soma a taxa de entrega (do comércio, no banco; só quando é entrega);
   - valida o cupom (existe, é do cliente, ativo, não expirado, não usado,
     vale para este comércio) e aplica o desconto (nunca abaixo de zero);
     marca o cupom como usado NA MESMA transação;
   - calcula a comissão (0 no modo assinatura);
   - cria o pedido (`status = 'enviado'`) com a chave de idempotência.
   Retry com a mesma chave devolve o pedido existente (não duplica).
4. O pedido aparece no painel do comerciante (notificação `pedido_recebido` +
   som de "novo pedido") e em "Meus pedidos" do cliente. Se o comerciante
   NÃO confirmar em 15 minutos, o pedido é cancelado automaticamente
   (`cancel_unconfirmed_orders`, chamado pelo GitHub Actions a cada 5 min)
   e o cliente é avisado (notificação `pedido_atualizado`).

## 6. Pagamento

- **Pix:** o app gera o código copia-e-cola (BR Code/EMV, CRC16) com o valor
  exato do pedido; o cliente paga no app do banco e avisa no WhatsApp.
- **Dinheiro/cartão na entrega:** pago ao receber.
- **Cartão online (MP):** o app chama `create-mp-preference` (Edge Function)
  → o cliente é redirecionado ao MP e paga lá (o app nunca vê o cartão) →
  o `mp-webhook` (HMAC-SHA256, idempotente) confirma o pagamento → o pedido
  vira `confirmado`. Se o MP estiver fora, o pedido fica salvo como pendente
  e o pagamento pode ser retomado (o pedido nunca se perde).

## 7. Entrega com rastreamento

1. O comerciante confirma o pedido (`confirmado`) → prepara (`preparando`).
2. Entrega: o comerciante usa o entregador próprio OU solicita um motoboy do
   pool (o pedido fica disponível; o motoboy aceita via `claim_delivery`).
3. A entrega é criada (`deliveries`: `aguardando_entregador → aceita →
   retirado → a_caminho → entregue / cancelado`). Cada transição sincroniza
   o status do pedido (trigger `sync_delivery_to_order`). Na criação, o
   banco gera o código de retirada de 4 dígitos (`codigo_retirada`) — o
   cliente, o motoboy e o comércio veem o mesmo código no app.
4. O motoboy envia a posição (geolocalização) durante a entrega ativa
   (`courier_locations` — só durante a entrega ativa; apagada ao fim).
   O cliente acompanha no mapa (ícone da moto, Leaflet + OpenStreetMap,
   atualizado a cada 10 s) no detalhe do pedido; sem posição, vê o status
   textual. O mapa só existe durante a entrega ativa (LGPD).
5. O motoboy confirma a retirada (`confirm_pickup`) e a entrega
   (`confirm_delivery`) digitando o código de 4 dígitos — o servidor
   confere (código errado = erro, sem avançar). O cliente confirma o
   recebimento no detalhe do pedido (`confirm_receipt`, só quando o pedido
   está `entregue`) — fica registrado no histórico.
6. Cada mudança de status é registrada (`order_status_history`) e notifica
   cliente, comerciante e motoboy (in-app + som).

## 8. Reclamação e resolução

1. O cliente recebe o produto com erro → abre a reclamação no app
   (`open_complaint`: categoria + descrição + foto opcional + item, quando
   for um item). O pedido vai para `em_disputa` (o status anterior fica
   guardado). O comerciante é notificado.
2. O comerciante recebe, avalia e **escolhe uma opção** daquela categoria
   (`resolve_complaint`). A resolução é executada IMEDIATAMENTE e o cliente
   é notificado. O pedido volta ao status anterior (exceto quando a opção é
   `cancelar_sem_cobranca` — aí o pedido fica `cancelado`).
3. Se a opção for `devolver_valor`: o comerciante consentiu (escolher a opção
   É o consentimento dele). A reclamação fica `aguardando_consentimento` e o
   cliente é notificado para confirmar. O cliente confirma
   (`confirm_complaint_refund` — o SEGUNDO consentimento) → a devolução é
   OBRIGATÓRIA e registrada (valor, forma, data, os dois consentimentos).
   O comerciante executa (Pix e confirma em `confirm_refund_sent`; MP
   estorno via Edge Function `mp-refund` — idempotente, nunca 2×) e a
   reclamação é resolvida; o pedido vai para `reembolsado` quando ainda
   está `em_disputa`. Se o cliente NÃO aceitar,
   ele rejeita (`reject_complaint_refund`) — a reclamação volta a `aberta`
   para o comerciante escolher outra opção (o prazo de 2h é renovado).
4. Se o comerciante NÃO responder em 2 horas: o app aplica a opção padrão
   daquela categoria (`apply_complaint_defaults`, via cron 1×/hora + pelo app)
   — a mais favorável ao cliente — e notifica os dois. É a EXCEÇÃO.
5. Se o cliente discordar da resolução: ele pode reabrir UMA vez
   (`reopen_complaint`). Depois disso, aplica-se o padrão.
6. Tudo é registrado: `complaint_events` (linha do tempo), `audit_log`,
   notificações. O Manoel nunca media.

## 9. Cupom (uso no próximo pedido)

1. O cupom nasce por uma resolução de reclamação (`cupom_desconto`/`credito`)
   ou por um cancelamento de pedido já pago (`cancelar_sem_cobranca`).
   Código único (`CHICO-XXXXXXXX`), validade 30 dias, uso único.
2. O cliente vê os cupons dele no app; o comerciante vê os cupons que emitiu.
3. No próximo pedido, o cliente informa o código; o `place_order` valida
   (do cliente, ativo, não expirado, não usado, vale para este comércio) e
   aplica o desconto no total; o cupom é marcado como usado na mesma transação.
   O pedido registra `cupom_codigo` + `desconto_centavos`.

## 10. Assinatura do comerciante (R$ 29/mês)

1. O comerciante autoriza UMA vez (cartão ou Pix Automático) na página do MP
   (`create-mp-subscription` → `init_point`).
2. Todo mês o valor é debitado automaticamente (MP Assinaturas).
3. O `mp-subscription-webhook` atualiza `plano_status`/`plano_ate` e registra
   em `subscription_events`.
4. Se o pagamento falhar: `plano_status = 'inadimplente'` → o `place_order`
   bloqueia novos pedidos até regularizar. O comerciante pode cancelar quando quiser.

## 11. Chat do pedido + WhatsApp

- **Chat:** no detalhe do pedido, o cliente envia uma mensagem
  (`order_messages` — só texto, v1); o comerciante recebe (notificação
  `nova_mensagem` + som) e responde. O RLS + o trigger garantem que só as
  partes do pedido veem/enviam. O app descobre a outra parte com
  `chat_partner_id` (017) — o cliente não vê o id do dono do comércio
  direto. Se o Realtime falhar, a mensagem é salva e aparece ao recarregar.
- **WhatsApp:** botão "Falar com o comerciante" (`wa.me/<número>` com a
  mensagem pré-preenchida sobre o pedido) + "Ligar" (`tel:`). Gratuito,
  sem infra para manter.

## 12. Notificações push (Web Push, grátis)

1. O usuário ativa em "Minha conta" → "Notificações" (`ativarPush`): o
   navegador pede a permissão, cria a assinatura (endpoint + chaves) e o
   app salva em `push_subscriptions` (uma por aparelho).
2. Quando uma notificação é criada no banco (`notifications` INSERT), o
   Database Webhook chama a Edge Function `send-push` (com
   `service_role`), que lê a notificação do banco, busca as assinaturas do
   usuário e envia via Web Push (VAPID). Assinaturas expiradas (404/410)
   são apagadas.
3. O service worker do PWA (`public/push-sw.js`, importado pelo SW do
   Workbox) mostra a notificação (título + mensagem) e abre `#/pedidos`
   ao tocar. Funciona com o app fechado (Android/desktop). iOS: só no PWA
   instalado (16.4+) — APNs nativo exige Apple Developer pago e não existe.
4. Desativar em "Minha conta" remove a assinatura deste aparelho.

## 13. MFA/TOTP do admin

1. O admin abre `#/admin` → "Verificação em duas etapas" → "Ativar":
   o Supabase Auth MFA cria o fator TOTP (`mfa.enroll`) e o app mostra o
   QR (gerado no cliente, pacote `qrcode`) + o segredo para digitação
   manual.
2. O admin escaneia no app autenticador (Google Authenticator, Authy,
   1Password) e digita o código de 6 dígitos (`mfa.challenge` +
   `mfa.verify`) — a inscrição só vale depois da confirmação.
3. Sem SMS. Sem bloqueio de acesso: o admin sem MFA vê o aviso, mas não
   é trancado para fora (a cobrança é processo, não trava técnica).


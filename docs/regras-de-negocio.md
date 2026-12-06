# Regras de negócio — Chico Aí

> Todas as regras definidas para o app, numa só página. Se uma regra mudar,
> esta doc muda junto (a documentação é parte da entrega).

## 1. Escopo: todos os comércios da cidade (não só comida)

- O Chico Aí é a plataforma dos COMÉRCIOS de Francisco Dumont/MG — todos os
  tipos: alimentação, barbearias, mercados, farmácias, serviços, varejo, etc.
- Categorias GERAIS e EXTENSÍVEIS (20 no banco; o comerciante pode sugerir
  um tipo novo, que vira categoria após aprovação do admin).
- O app serve UMA cidade (Francisco Dumont). O campo `cidade`/`cidade_uf` em
  `businesses` e `profiles` deixa o caminho aberto para uma cidade vizinha no
  futuro — sem multi-cidade agora.
- Oportunidade futura (não construir agora): vender o app para a prefeitura.

## 2. Monetização: assinatura mensal (R$ 29/mês, automática)

- **Modalidade:** assinatura mensal de **R$ 29/mês** por comerciante (o valor
  pode ser ajustado depois; a modalidade é essa). Cobrança AUTOMÁTICA e
  RECORRENTE (Mercado Pago Assinaturas / Pix Automático — o comerciante
  autoriza UMA vez; o valor é debitado todo mês). Nada de Pix manual.
- **Suspensão automática:** se o pagamento falhar, o acesso do comerciante é
  suspenso AUTOMATICAMENTE (`plano_status = 'inadimplente'` → o `place_order`
  bloqueia novos pedidos até regularizar). O comerciante pode cancelar quando quiser.
- **Pagamento do cliente vai direto ao comerciante** (Pix/MP). A remuneração
  do Manoel (Armadaine) é separada e automática — nunca Pix manual.
- **Estados:** `trial` (novo comércio, sem cobrança) · `ativo` · `inadimplente`
  · `isento` · `cancelado`. O `plano_ate` é a data de vencimento.
- A cobrança é a assinatura da **Armadaine** (conta MP do Manoel) — não a do
  comerciante. O comerciante tem a SUA conta MP para receber os pedidos.

## 3. Catálogo: produtos E serviços

- O comerciante cadastra com **FOTO, DESCRIÇÃO e PREÇO** (além de categoria
  e disponibilidade). Sem produto cadastrado, não há pedido.
- **Produto** (físico, com entrega): ex. lanche, marmita, remédio.
- **Serviço** (com duração e agendamento): ex. corte de cabelo — `duracao_min`
  (30 min), `consumo` (`no_local` / `a_domicilio` / `ambos`). O "pedido" de
  um serviço é um **agendamento** (`appointments`: data/hora, status
  agendado → confirmado → concluido / cancelado / falta).
- O fluxo completo: cadastro → catálogo → pedido → entrega → pagamento.

## 4. Entrega híbrida

- O entregador pode ser de DOIS tipos: (a) **próprio do comerciante**
  (`couriers.business_id` = o comércio dele) e (b) **do pool** (motoboy
  cadastrado no app, `business_id` NULL, disponível para qualquer comércio).
- Cadastro de motoboy: nome, telefone, veículo/placa, CNH (se aplicável), Pix
  para recebimento. Nasce `pendente` e precisa de APROVAÇÃO do admin (o mesmo
  padrão do comerciante — ninguém entrega sem aprovação).
- O comerciante escolhe, por pedido (ou na configuração dele): entregador
  próprio OU solicitar um motoboy do pool. No pool, o pedido fica disponível
  para os motoboys aprovados e disponíveis — o motoboy **aceita** a entrega
  (`claim_delivery`, atômico: `SELECT ... FOR UPDATE`).
- A entrega fica vinculada ao pedido (quem entrega, status, horários de
  retirada/entrega). O cliente acompanha (tracking) e recebe notificações.
- RLS: motoboy só vê as entregas dele; comerciante só as dele; admin vê tudo.
- **No app (implementado 2026-12-06 — a seção que faltava):**
  - Cadastro em `#/entregador` (o motoboy se cadastra com a própria conta;
    o vínculo próprio só aceita um comércio dele — o app confere).
  - Painel do motoboy em `#/painel-entregador`: disponibilidade
    (liga/desliga), entregas do pool esperando aceite, minhas entregas
    (avançar o status) e envio da posição GPS durante a entrega ativa.
  - Painel do comerciante: aba **Entregadores** (quem entrega por ele) e,
    em cada pedido confirmado/em preparo, a escolha **próprio ou pool**.
  - Admin (`#/admin`): aprova/rejeita motoboys e vincula um motoboy do pool
    a um comércio (só o admin muda o vínculo).
  - O motoboy do pool **vê** as entregas aguardando aceite (policy
    `deliveries_select_pool_disponiveis`, 009) e é **avisado** por
    notificação `entrega_disponivel` (trigger, 009) — sem isso o pool não
    funcionaria: ele nunca saberia que há entrega esperando. O motoboy
    **lê o pedido da entrega dele** (policy `orders_select_courier`, 009:
    endereço para entregar) — o telefone do cliente não está no pedido; o
    contato com o cliente continua pelo comerciante (chat do pedido).

## 5. Acompanhamento (tracking) e notificações

- **Timeline de status** do pedido: `enviado → confirmado → preparando →
  a_caminho → entregue / cancelado` (mais `em_disputa`,
  `problema_na_entrega` e `reembolsado`, ver §8). Cada mudança é registrada
  com timestamp em `order_status_history` (auditoria + histórico do cliente)
  e notifica cliente e comerciante em tempo real (Realtime). O cliente vê a
  linha do tempo no detalhe do pedido (`#/pedidos` → "Ver detalhes").
- **Cancelamento automático:** se o comerciante não confirmar o pedido em
  **15 minutos**, o pedido é cancelado automaticamente
  (`cancel_unconfirmed_orders`, GitHub Actions a cada 5 min) e o cliente é
  avisado. O pedido nasce pendente — não fica parado esperando para sempre.
- **Notificações** (in-app + registro na tabela `notifications`): pedido
  recebido, confirmado, em preparo, saiu para entrega, entregue, cancelado,
  entrega disponível/aceita/retirada/entregue, nova mensagem, reclamação
  aberta/resolvida/padrão/reaberta, cupom gerado, devolução. **Web Push
  implementado (2026-12-06, grátis):** o usuário ativa em "Minha conta" →
  "Notificações" e recebe os avisos mesmo com o app fechado (Android e
  desktop; iOS só no PWA instalado, 16.4+). O push nativo por APNs (iOS)
  NÃO existe — exige Apple Developer pago. A Edge Function `send-push`
  envia (deploy pendente — navegador) e o service worker mostra a
  notificação.
- **Som de notificações:** quando uma notificação chega, o app toca um som
  curto (Web Audio API, tons gerados — sem arquivo, sem copyright). Dois
  tons: `pedido` (novo pedido — mais marcante, duas notas) e `suave` (o
  resto). O usuário pode ligar/desligar o som em #/conta (padrão: ligado).
  No iOS, o áudio só toca depois de uma interação do usuário (política do
  Safari). O som respeita o modo silencioso do aparelho. O som só toca com
  uma notificação real — nunca à toa, nem em loop.

## 6. GPS / mapa em tempo real

- O motoboy envia a posição (geolocalização do aparelho) periodicamente
  durante a entrega ativa; o cliente vê no mapa via Realtime.
- **Ícone da moto** no mapa, se movendo enquanto ele anda.
- **Privacidade (LGPD):** só quem está envolvido na entrega (cliente,
  comerciante, motoboy, admin) vê a posição (RLS). A posição é ao vivo SÓ
  durante a entrega ativa — quando a entrega termina (`entregue`/
  `cancelado`), a posição é APAGADA (trigger `cleanup_courier_location`).
  Não há rastreamento fora do horário de entrega.
- **Mapa gratuito:** OpenStreetMap + Leaflet (sem chave, sem cobrança) e
  Nominatim para geocodificação. NUNCA Google Maps (pago). **A UI do mapa
  existe (2026-12-06):** no detalhe do pedido, durante a entrega ativa —
  o ícone da moto se move (posição buscada a cada 10 s; o ponto verde é o
  comércio). Sem posição, o cliente vê o status textual.

## 7. Promoções

- O comerciante cria uma promoção para um produto/serviço do catálogo:
  **tipo** (porcentagem % OU preço promocional fixo), **valor**, **data/hora
  de início e fim**, **limite** opcional (quantidade máxima em promoção).
  Pode ativar e desativar quando quiser.
- O produto em promoção mostra o preço promocional (com o preço original
  riscado) e o selo "Promoção" — no catálogo do comércio e na página de
  ofertas. O comerciante cria/gerencia as promoções na aba Promoções do
  painel (produto, % ou preço fixo, início/fim, limite opcional, ativar/
  pausar/remover).
- **O total do pedido usa o preço promocional, validado no servidor**
  (`place_order`): aplica a promoção ATIVA e VÁLIDA no momento do pedido;
  rejeita preço promocional inválido (expirada, desativada, preço que não
  bate). Se a promoção expirou entre o cliente ver o preço e fechar o
  pedido, o pedido usa o preço NORMAL — e o carrinho AVISA explicitamente
  o que mudou e pede uma segunda confirmação antes de fechar.
- **Expiração automática:** a vigência é avaliada no momento do pedido
  (`ativo AND agora ENTRE início E fim AND limite não atingido`). Quando a
  data de fim chega, o preço volta ao normal sozinho.
- **Validação:** desconto nunca deixa o preço negativo ou zero; fim depois
  do início; a promoção só vale para produtos/serviços daquele comerciante;
  só o dono (ou admin) cria/edita/desativa (RLS + trigger).
- **Auditoria:** cada promoção criada/editada/desativada é registrada
  (`audit_log`); o pedido registra qual promoção foi aplicada (no snapshot
  do item: `preco_original_centavos` + `promocao_id`).

## 8. Reclamações e intercorrências

- **O cliente abre** a reclamação vinculada ao pedido (categoria +
  descrição + foto opcional). O pedido vai para `em_disputa` (o status
  anterior fica guardado para restaurar na resolução).
- **Categorias:** `item_errado`, `item_faltando`, `atraso`, `qualidade`,
  `cancelamento`, `pagamento`, `endereco`, `outro`.
- **O COMERCIANTE decide (regra, maioria dos casos):** ele recebe a
  reclamação, avalia e escolhe entre as OPÇÕES pré-definidas daquela
  categoria (ele não inventa a resolução). A resolução escolhida é executada
  IMEDIATAMENTE pelo app e o cliente é notificado.
- **Opções por categoria** (ver `complaint_options` no banco):
  - `item_faltando`: `devolver_valor` · `cupom_desconto` · `credito` · `reenviar_item`
  - `item_errado`: `devolver_valor` · `cupom_desconto` · `credito` · `reenviar_item`
  - `atraso`: `cupom_desconto` · `credito` · `cancelar_sem_cobranca`
  - `qualidade`: `cupom_desconto` · `credito` · `reenviar_item`
  - `cancelamento`: `cancelar_sem_cobranca` · `cupom_desconto` · `credito`
  - `pagamento`: `devolver_valor` · `cupom_desconto` · `credito`
  - `endereco`: `cupom_desconto` · `credito` · `reenviar_item`
  - `outro`: `cupom_desconto` · `credito`
- **Padrão automático por prazo (EXCEÇÃO, rede de segurança):** se o
  comerciante NÃO responder em **2 HORAS**, o app aplica AUTOMATICAMENTE a
  opção padrão daquela categoria (a mais favorável ao cliente — ver
  `complaint_default_option`; para `item_faltando`/`item_errado` o cupom é
  no valor do item; para os demais, 10% do total do pedido). Nenhuma
  reclamação fica sem resolução e o Manoel nunca precisa intervir. O padrão
  é aplicado pelo cron `complaint-defaults.yml` (1×/hora) e pelo app.
- **Reabertura:** o cliente pode reabrir UMA vez se discordar (volta ao
  comerciante com as mesmas opções; se o comerciante não responder em 2h,
  aplica-se o padrão). Depois disso, não há mais reabertura.
- **O Manoel NUNCA é o mediador/decisor.** O cliente nunca decide sozinho a
  resolução (ele abre a reclamação e, no máximo, reabre uma vez).
- **Estados do pedido:** além de `enviado → confirmado → preparando →
  a_caminho → entregue / cancelado`, há `em_disputa` (reclamação aberta),
  `problema_na_entrega` (a entrega falhou) e `reembolsado` (a devolução
  consensual foi executada — o registro na reclamação continua, os dois
  coexistem). Toda transição é registrada (`order_status_history`) e
  auditada. O estado `reembolsado` aparece na linha do tempo do pedido.
- **Prevenção:** o comerciante CONFIRMA o pedido antes de preparar (se não
  confirmar em 15 min, o pedido é cancelado automaticamente); confere os
  itens antes de despachar; o motoboy confirma a retirada e a entrega com
  o código de 4 dígitos (`confirm_pickup` / `confirm_delivery` — o servidor
  confere o código); o cliente confirma o recebimento (`confirm_receipt`).
  Cada confirmação é registrada. O código de retirada é gerado no banco por
  entrega (`deliveries.codigo_retirada`) e aparece para o cliente (detalhe
  do pedido), o motoboy (painel dele) e o comércio (painel).
- **Onde o cliente e o comércio resolvem:** o cliente abre e acompanha a
  reclamação no detalhe do pedido (com foto opcional — enviada ao bucket
  `fotos` —, resposta, cupom gerado, reabertura única e aceite/recusa da
  devolução); o comércio responde na aba Reclamações do painel (opções
  pré-definidas, cupom gerado, confirmação da devolução executada).
- **Cenários de erro mapeados** (cada um com estado, notificação e resolução):
  item errado, item faltando, atraso, cancelamento (por qualquer lado),
  pagamento com problema, qualidade ruim, endereço errado, comerciante não
  confirmou, motoboy não retirou/não entregou, cliente ausente, sem estoque
  após o pedido, preço diferente do anunciado. Ver `docs/fluxos.md` §7.

## 9. Nunca mexer no dinheiro de ninguém (regra crítica)

- O app **NUNCA remove dinheiro de ninguém UNILATERALMENTE / À FORÇA** —
  nenhuma devolução automática forçada, nenhum estorno automático, nenhum
  desconto na conta do comerciante sem ele concordar. Isso é proibido.
- A resolução é **CUPOM DE DESCONTO, CRÉDITO no app, REENVIO/substituição
  ou CANCELAMENTO SEM COBRANÇA** — nunca reembolso em dinheiro forçado.
- **Devolução consensual do item faltante é OBRIGATÓRIA:** quando o
  comerciante E o cliente CONSENTEM (os dois concordam), a devolução do
  valor daquele item é OBRIGATÓRIA e executada imediatamente. O consentimento
  é explícito e registrado: o comerciante escolhe a opção `devolver_valor`
  (isso é o consentimento dele) e o cliente confirma que aceita (isso é o
  consentimento dele). Sem os dois, NÃO há devolução em dinheiro. O valor é
  EXATAMENTE o do item (server-side, do snapshot do pedido). A execução é:
  Pix — o comerciante envia e confirma em `confirm_refund_sent`; cartão
  online — a Edge Function `mp-refund` executa o estorno parcial no MP
  (`POST /v1/payments/{id}/refunds`, idempotente — nunca 2× o mesmo
  pagamento) e grava `devolucao_mp_refund_id`. Nos dois caminhos, o pedido
  vai para `reembolsado` quando ainda está `em_disputa`.
- **Cancelamento sem cobrança:** se o pedido for cancelado ANTES do pagamento
  ser capturado, o cliente simplesmente NÃO é cobrado. Se o pagamento JÁ foi
  capturado (cartão online com pagamento MP) e o pedido for cancelado, a
  resolução é um CUPOM/CRÉDITO no valor do pedido — nunca estorno em dinheiro
  sem consentimento. O ideal seria capturar o dinheiro SÓ DEPOIS que o
  comerciante confirmar o pedido (autorização na hora do pedido, captura na
  confirmação) — **avaliado em 2026-12-06 e NÃO VIÁVEL no Checkout Pro atual**
  (a preferência captura na aprovação, sem `capture_mode`; a separação só
  existe na API de Orders do MP, e migrar para ela é outro projeto — ver
  `docs/seguranca.md`, subitem Pagamentos). Modelo atual MANTIDO: captura na
  aprovação + cupom/crédito se o pedido já pago for cancelado.
- **Cupom:** código único, valor/% claro, validade (30 dias), a qual
  comerciante vale (ou a qualquer um), uso único (1×), validado no servidor
  (não pode ser reutilizado, expirado, nem usado por outro cliente — RLS).
  O desconto do cupom é aplicado no total do pedido (server-side) e registrado
  no pedido (`cupom_codigo` + `desconto_centavos`). O comerciante vê os cupons
  que ele emitiu (e o custo deles) no painel; o cliente vê os cupons dele no app.

## 10. Comunicação cliente ↔ comerciante

- **WhatsApp (canal principal):** botão "Falar com o comerciante" — link
  `wa.me/<número>` com mensagem pré-preenchida referenciando o pedido
  (`waLinkPedido`, em `src/lib/contacts.ts`). Gratuito, risco mínimo (é um
  link), suporte mínimo. Aparece na página do comerciante e no detalhe do
  pedido. **Ligar** (`tel:`) como alternativa.
- **Chat dentro do app (AGORA, lado a lado com o WhatsApp):** conversa
  vinculada ao PEDIDO (cliente ↔ comerciante daquele pedido), só texto na v1,
  tempo real via Realtime, tabela `order_messages` (RLS: só as partes do
  pedido + admin), notificação de mensagem nova. Se o Realtime falhar, a
  mensagem ainda é salva no banco e aparece ao recarregar — e o WhatsApp está
  lá como alternativa. Dois canais REDUZEM o risco.
- **Privacidade:** o número de WhatsApp do comerciante é contato comercial
  (ele quer ser encontrado) — mas não em texto solto em lugar público; use o
  botão/link. O telefone do CLIENTE só é visível ao comerciante nos pedidos
  dele (RLS).

## 11. Login (e-mail/senha + Google)

- **Duas opções, lado a lado** (Google é ADIÇÃO, não substituição):
  (1) **E-mail + senha** (cadastro com nome/e-mail/telefone/endereço, senha
  forte — mín. 12 caracteres, letra + número — recuperação por e-mail) e
  (2) **Continuar com Google** (OAuth 2.0 — o usuário autoriza no Google,
  nenhuma senha é compartilhada, o Supabase gerencia os tokens). Nenhuma some.
- **2FA por SMS está FORA do escopo** (decisão do Manoel, ~14:47): exige
  provedor de SMS pago (conflita com custo zero) e gera carga de suporte.
  O 2FA por aplicativo autenticador (TOTP — gratuito) está IMPLEMENTADO
  para o admin (2026-12-06): inscrição com QR + código de 6 dígitos em
  `#/admin` → "Verificação em duas etapas" (`src/lib/mfa.ts`,
  `supabase.auth.mfa`). Sem bloqueio de acesso: o admin sem MFA vê o aviso,
  mas não é trancado para fora. O login continua seguro com senha forte,
  confirmação de e-mail, expiração de sessão e proteção contra força bruta.
- **Senha (baseline B1):** mínimo de **12 caracteres**, com letra e número —
  vale para cadastro e troca de senha (`src/api/auth.ts`); o login existente
  não quebra (quem já tem senha de 8 caracteres continua entrando).
- **PWA híbrido:** o Chico Aí é um PWA — funciona em Android, iOS e desktop
  com um único código (instalável no Android Chrome e no iOS Safari).

## 12. Ajuda e suporte

- **FAQ / central de ajuda:** `help_articles` (5 artigos: como pedir,
  como pagar, entrega/retirada, cadastrar comércio, assinatura do comerciante).
  A tela `#/ajuda` mostra os artigos e abre tickets.
- **Canal de suporte:** `support_tickets` (status aberto → em_atendimento →
  resolvido/fechado; `atendido_por` = `humano` / `agente_ia`; `agente_id`).
  O usuário abre o ticket em `#/ajuda` escolhendo o canal (app, WhatsApp ou
  e-mail) e acompanha a resposta na mesma tela. A princípio o suporte é o
  Manoel (com a ajuda da Pôti). Depois, quando crescer, um TIME DE AGENTES
  DE IA vai cuidar do suporte — a arquitetura já está aberta para isso (o
  canal pode ser atendido por agentes).
- **UX intuitiva:** dados claros, bons padrões, respostas consistentes — nada
  que confunda quem usa.

## 13. Design system (cores da bandeira de Francisco Dumont)

- AZUL `#007BC1` (principal), VERDE `#00913C` (secundária), BRANCO `#FFFFFF`,
  DOURADO `#F2B705` (acento/CTAs), AZUL-CÉU `#0BC6F9` (apoio). Fonte: Nunito.
- Elegante, moderno, bem estruturado — NUNCA "simples"/"mínimo"/"básico".
  O visual final aguarda as diretrizes do Manoel, mas as CORES já estão
  definidas (bandeira). Tokens em `src/design-tokens.css`.

## 14. Custo zero e escala

- Só APIs/serviços GRATUITOS (Supabase Free + GitHub Pages Free + MP
  gratuito + OpenStreetMap). Ver `docs/custo-zero.md` e `docs/escala.md`.


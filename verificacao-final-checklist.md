# Chico Aí — Checklist de verificação final (Pôti verifica TUDO, não só motoboys)

Ordem do Manoel (2026-12-06 ~16:27): verificar com rigor TODAS as decisões combinadas, não apenas a seção dos motoboys. Este arquivo é a lista completa para a verificação final, quando o subagente e19ac94a entregar o relatório.

Para cada item: PASS/FAIL + evidência (arquivo, commit, teste, captura do app no ar). Nada declarado sem evidência.

## 1. Base
- [ ] App nasce VAZIO (sem seed de comércios; os 37 estabelecimentos são só pesquisa)
- [ ] Supabase é o back-end REAL e ÚNICO (sem mock local como fonte)
- [ ] Sem VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY → tela "Configuração pendente" (não quebrar)
- [ ] App no ar (Pages) com o back-end ligado (tela de configuração some quando as chaves estão no Pages)

## 2. Cadastros
- [ ] Cliente: nome, e-mail, telefone, endereço, senha forte, recuperação de senha
- [ ] Comerciante: login obrigatório, categoria, CNPJ OPCIONAL, foto URL v1, chave Pix, horários, taxa de entrega, pedido mínimo, chave pública MP
- [ ] Comerciante nasce `pendente`, admin aprova (não entra no ar sem aprovação)

## 3. Pagamentos
- [ ] Pix BR Code/CRC16 direto ao comerciante (grátis)
- [ ] Pagamento na entrega (grátis)
- [ ] Mercado Pago Checkout Pro por comerciante (Edge Functions create-mp-preference + mp-webhook)
- [ ] HMAC-SHA256 validando o webhook do MP (assinatura inválida rejeitada)
- [ ] Taxa do MP explícita no checkout, configurável por comerciante
- [ ] RLS em TODAS as tabelas; service_role NUNCA no cliente
- [ ] Totais calculados no servidor (place_order) — nunca confiar no valor do cliente
- [ ] Custo ZERO para o Manoel

## 4. Segurança (baseline §2, rigor máximo)
- [ ] RLS em todas as tabelas (verificado, não só declarado)
- [ ] service_role nunca no cliente; segredos só em variáveis de ambiente
- [ ] Validação no servidor; anti-injeção; LGPD
- [ ] Log de auditoria append-only
- [ ] Nunca armazenar dados de cartão
- [ ] TLS + criptografia em repouso verificados
- [ ] Rate limiting (Edge Functions + back-end)

## 5. Camadas adicionais de segurança
- [ ] MFA no painel/admin
- [ ] Backups/PITR ativados se o Free permitir, senão documentado
- [ ] Auth: confirmação de e-mail obrigatória, política de senha forte, expiração de sessão, proteção contra força bruta
- [ ] Edge Functions: rate limiting + CORS restrito
- [ ] Headers de segurança + CSP no PWA
- [ ] Log de auditoria; restrição de IP se viável; WAF avaliado
- [ ] Segredos do MP no Vault (nunca no código)

## 6. Resiliência + previsibilidade
- [ ] Tratamento de erro estruturado (sem vazar stack trace/dado sensível, sem erro silencioso — tudo logado)
- [ ] Transações atômicas, constraints, chaves de idempotência em pedidos/pagamentos
- [ ] Retry com backoff no MP; webhook idempotente
- [ ] Degradação graciosa (pedido salvo como pendente se o MP cair — nunca perdido)
- [ ] Máquina de estados do pedido clara; formato de erro consistente; log de cada transição
- [ ] Migrations idempotentes com rollback documentado; E2E cobre os caminhos de erro

## 7. Funcionalidades (nível iFood)
- [ ] Rastreamento do pedido em tempo real (timeline de status via Supabase Realtime)
- [ ] Notificações (push + in-app) para cliente E comerciante em cada mudança de status (se push nativo inviável no Free: in-app + tabela de notificações + push registrado como pendente)
- [ ] Entregas híbridas (ver seção 9)

## 8. Não é cópia do iFood
- [ ] UMA cidade (Francisco Dumont); sem infra multi-cidade agora
- [ ] Schema deixa o caminho aberto (campo cidade/região) sem implementar multi-cidade
- [ ] Funcionalidades completas e robustas, dimensionadas para cidade pequena

## 9. Entregas híbridas (motoboys)
- [ ] Cadastro do motoboy no app (nasce `pendente`, admin aprova)
- [ ] Painel do motoboy (ver/aceitar entregas do pool, atualizar status, disponibilidade)
- [ ] Comerciante escolhe por pedido (ou por configuração): entregador próprio OU pool
- [ ] Entrega vinculada ao pedido (quem entrega, status da entrega, horários de retirada/entrega)
- [ ] Admin também lista motoboys pendentes
- [ ] RLS: motoboy só vê as entregas dele; comerciante só as dele; admin vê todas
- [ ] GPS (005) + chat do pedido acompanham a entrega/motoboy; notificações ligadas
- [ ] VERIFICADO VISUALMENTE no app no ar (não só no código)

## 10. Identidade visual
- [ ] Cores da bandeira: azul #007BC1 (primária), verde #00913C, branco #FFFFFF, dourado ~#F2B705, azul-céu #0BC6F9
- [ ] Fonte Nunito
- [ ] NADA de "simples", "mínimo", "básico", "só o essencial" no app nem nos docs
- [ ] Elegante, moderno, bem estruturado (não redesenhar o layout — aguarda as diretrizes dele)

## 11. Arquitetura / amarração
- [ ] Tudo ligado: pedidos ↔ comerciantes ↔ clientes ↔ entregadores ↔ entregas ↔ notificações ↔ pagamentos ↔ status (FKs, triggers, Realtime, Edge Functions, sem dado órfão, sem fluxo desconectado)
- [ ] Schema normalizado e limpo, nomes consistentes, índices, constraints, RLS alinhado aos relacionamentos
- [ ] Schema documentado (ERD/doc de schema)

## 12. Monetização (Opção A — decidida)
- [ ] Assinatura mensal R$ 29/mês (valor ajustável depois; o MODELO é A)
- [ ] Cobrança recorrente AUTOMÁTICA (MP Assinaturas / Pix Automático — comerciante autoriza uma vez; se falhar, acesso suspenso automaticamente)
- [ ] Campos no comerciante: plano, status (ativa/inadimplente/cancelada), vencimento
- [ ] Bloqueio automático de pedidos quando inadimplente
- [ ] Pagamento do cliente vai direto ao comerciante (Pix/MP); remuneração do Manoel separada e AUTOMÁTICA, nunca Pix manual

## 13. UX + ajuda/suporte
- [ ] Muito intuitivo (cliente e comerciante)
- [ ] FAQ/central de ajuda + canal/solicitação de suporte
- [ ] Arquitetura aberta para time de agentes de IA no suporte (NÃO construir agora)

## 14. Catálogo de produtos
- [ ] Comerciante cadastra produtos com FOTO, DESCRIÇÃO, PREÇO (+ categoria, disponibilidade)
- [ ] Fluxo completo ligado: cadastro → catálogo → pedido → entrega → pagamento

## 15. Todo o comércio (não só comida)
- [ ] Categorias gerais e extensíveis (comida, barbearia, mercado, farmácia, serviços, varejo)
- [ ] Catálogo suporta PRODUTOS (físicos, entrega) E SERVIÇOS (ex.: corte de cabelo — duração + agendamento, no local ou em casa)
- [ ] Pedido = pedido de produto (entrega) OU agendamento de serviço (horário marcado)

## 16. GPS / mapa / rastreamento em tempo real
- [ ] GPS + mapa com localização em tempo real durante a entrega; ícone de moto se movendo no mapa
- [ ] Motoboy envia posição periodicamente; cliente vê via Supabase Realtime
- [ ] RLS: só os envolvidos veem a posição; posição ao vivo SÓ durante entrega ativa (LGPD)
- [ ] Mapa/GPS SÓ gratuito: OpenStreetMap + Leaflet (ou MapLibre) + Nominatim — NUNCA Google Maps (pago)

## 17. Custo zero + APIs gratuitas
- [ ] TODAS as APIs/serviços verificados como GRATUITOS
- [ ] Limites do Supabase Free verificados como suficientes; se algum limite for gargalo real, registrado (nada pago implementado)

## 18. Login (facilitado + híbrido + Google)
- [ ] Login com Google (OAuth 2.0, Supabase Auth) + botão "Continuar com Google"
- [ ] E-mail + senha CONTINUA (cadastro completo, senha forte, recuperação) — Google é ADIÇÃO, não substituição
- [ ] PWA verificável em Android e iOS (instalável, responsivo, login nos dois)
- [ ] 2FA por SMS REMOVIDO (não implementar); TOTP só como avaliação futura/opcional

## 19. Comunicação cliente ↔ comerciante
- [ ] WhatsApp: botão "Falar com o comerciante" (wa.me/<número> com mensagem pré-preenchida sobre o pedido) na página do comerciante e no detalhe do pedido + botão "Ligar" (tel:)
- [ ] Chat DENTRO DO APP: conversa vinculada ao PEDIDO (cliente ↔ comerciante daquele pedido), só texto na v1, tempo real via Realtime, tabela de mensagens com RLS, notificação de mensagem nova, no detalhe do pedido
- [ ] Privacidade: WhatsApp do comerciante via botão (não em texto solto); telefone do cliente só visível ao comerciante nos pedidos dele (RLS)

## 20. Reclamações e intercorrências
- [ ] Sistema de reclamações vinculado ao pedido: categoria (item errado, faltante, atraso, qualidade, cancelamento, pagamento, endereço, outro), descrição, foto opcional; comerciante pode responder
- [ ] Manoel NÃO media: tudo decidido AUTOMATICAMENTE no app, regras aplicadas agora, resolução imediata
- [ ] Fluxo: cliente abre → comerciante avalia → escolhe entre opções PRÉ-DEFINIDAS por categoria → app executa imediatamente → cliente notificado; comerciante pode escrever mensagem (não substitui escolher uma opção)
- [ ] Comerciante decide na maioria dos casos; padrão automático (ex.: sem resposta em 2h) só como rede de segurança
- [ ] Cliente pode reabrir UMA vez se discordar (volta ao comerciante; sem resposta no prazo, aplica-se o padrão) — sem loop infinito
- [ ] NUNCA MEXER NO DINHEIRO: resolução = cupom de desconto/crédito/reenvio — nunca reembolso forçado, estorno, devolução de Pix cobrada, chargeback ou dedução
- [ ] REEMBOLSO CONSENSUAL É OBRIGATÓRIO: com consentimento EXPLÍCITO e REGISTRADO dos dois (comerciante escolhe "devolver o valor" + cliente confirma), devolver o valor exato daquele item, imediatamente; sem os dois, não há devolução em dinheiro
- [ ] Cenários mapeados (item errado, faltante, atraso, cancelamento por qualquer lado, pagamento com problema, qualidade, endereço errado, comerciante não confirmou, motoboy não retirou/entregou, cliente ausente, sem estoque, preço diferente)
- [ ] Máquina de estados ampliada: pendente → confirmado → em preparo → entregue / cancelado, MAIS "em disputa", "reembolsado" (só via consensual), "problema na entrega"; transições claras, log de cada uma
- [ ] Prevenção: comerciante confirma o pedido antes de preparar (se não confirmar em X min, pedido volta/cancela com aviso); confere itens antes de despachar; motoboy confirma retirada e entrega (com código do pedido se viável); cliente confirma recebimento; cada confirmação registrada
- [ ] Auditoria: toda reclamação, resposta e resolução registrada (quem, quando, o quê); notificações a cliente, comerciante e admin em cada evento

## 21. Promoções dos comerciantes
- [ ] Promoção por produto/serviço (desconto % OU preço promocional fixo; início/fim; limite opcional)
- [ ] Preço promocional visível (original riscado + selo "Promoção"; seção/aba de promoções se viável)
- [ ] Total do pedido usa o preço promocional VALIDADO no servidor (place_order aplica a promoção ativa/válida e REJEITA preço promocional inválido; se expirar entre ver e fechar, usa preço normal e avisa o cliente)
- [ ] Expiração automática; validação (preço nunca negativo/zero, fim depois do início, só produtos daquele comerciante, só o dono ou admin — RLS; tudo no servidor); auditoria

## 22. Segurança em pagamentos (MP = banco)
- [ ] Credenciais MP SÓ no Vault/segredos do Supabase (nunca no código/cliente/logs)
- [ ] HMAC-SHA256 no webhook (assinatura inválida rejeitada)
- [ ] NUNCA armazenar dados de cartão (só preference/payment ID + status)
- [ ] TODOS os valores (totais, descontos, cupons, promoções, reembolsos consensuais) calculados/validados NO SERVIDOR
- [ ] Idempotência no webhook (nunca processar 2×) e na criação de preference/pagamento (nunca cobrar 2×)
- [ ] Token de acesso MP do comerciante é segredo dele (por comerciante, RLS + Vault)

## 23. Sons de notificação
- [ ] SOM em eventos (novo pedido p/ comerciante, mudança de status p/ cliente, nova mensagem, nova reclamação, resolução aplicada, etc.); sons distintos por tipo quando viável, senão um som + registrado como pendente
- [ ] Web Audio API ou áudio curto livre de direitos (NUNCA com copyright); funciona em Android e iOS (iOS só após interação — política do Safari; registrar a limitação se aplicar); respeita modo silencioso
- [ ] Configuração ligar/desligar som (padrão LIGADO); som só em notificação real, nunca aleatório/em loop

## 24. Documentação no GitHub
- [ ] README.md + docs/arquitetura.md + docs/regras-de-negocio.md + docs/seguranca.md (com subitem "Pagamentos (Mercado Pago)") + docs/fluxos.md + docs/custo-zero.md + docs/escala.md — todos ATUALIZADOS com o código
- [ ] Relatório final com TODAS as seções pedidas + evidências; qualquer FAIL/pendência declarado abertamente

## 25. Verificação final (Pôti)
- [ ] CI verde + Pages verde no HEAD final
- [ ] E2E passando (incluindo caminhos de erro)
- [ ] App no ar funcionando com o back-end (tela "Configuração pendente" some)
- [ ] Seção dos motoboys verificada VISUALMENTE no app no ar
- [ ] Cada item acima com PASS/FAIL + evidência; nada declarado sem verificar

// Tipos do Chico Aí — espelham o esquema do Supabase
// (supabase/migrations/001_init.sql + 002_perfil_mercadopago.sql).
// Código e nomes técnicos em inglês; tudo que o usuário vê é pt-BR.

export type DayOfWeek = 'dom' | 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab';

export const DAYS: DayOfWeek[] = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

export const DAY_LABELS: Record<DayOfWeek, string> = {
  dom: 'domingo',
  seg: 'segunda',
  ter: 'terça',
  qua: 'quarta',
  qui: 'quinta',
  sex: 'sexta',
  sab: 'sábado',
};

export const DAY_SHORT: Record<DayOfWeek, string> = {
  dom: 'dom',
  seg: 'seg',
  ter: 'ter',
  qua: 'qua',
  qui: 'qui',
  sex: 'sex',
  sab: 'sáb',
};

/** Horário semanal: para cada dia, [abre, fecha] em "HH:MM" ou null (fechado/sem dado).
 *  Fecha menor que abre (ex.: ["08:00","01:00"]) = fecha na madrugada do dia seguinte. */
export type WeekHours = Record<DayOfWeek, [string, string] | null>;

export type BusinessStatus = 'ativo' | 'pendente' | 'inativo';

export interface Category {
  id: string;
  nome: string;
  /** Nome do ícone (SVG inline, sem emoji). */
  icone: string;
  ordem: number;
}

export interface BusinessBase {
  id: string;
  nome: string;
  categoria_id: string;
  descricao: string | null;
  endereco: string | null;
  bairro: string | null;
  cep: string | null;
  latitude: number | null;
  longitude: number | null;
  place_id: string | null;
  /** E.164 com +, ex.: +5538998750466 */
  telefone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  facebook: string | null;
  website: string | null;
  /** Chave Pix do comerciante (para receber por Pix — sem custo por transação). */
  pix_chave: string | null;
  /** Tipo da chave Pix: cpf | cnpj | telefone | email | aleatoria */
  pix_tipo: PixKeyType | null;
  horario: WeekHours | null;
  /** Texto original do horário informado no cadastro (para conferência). */
  horario_original: string | null;
  foto_url: string | null;
  verificado: boolean;
  status: BusinessStatus;
  fonte: string | null;
  /** Nota do cadastro (ex.: observação do comerciante ou do admin). */
  observacao: string | null;
  /** CNPJ (opcional — o cadastro NÃO exige CNPJ). */
  cnpj: string | null;
  /** O comércio entrega? (iFood: entrega e/ou retirada). */
  aceita_entrega: boolean;
  /** O comércio aceita retirada no local? */
  aceita_retirada: boolean;
  /** Taxa de entrega em centavos (0 = grátis / a combinar). */
  taxa_entrega_centavos: number;
  /** Pedido mínimo em centavos (0 = sem mínimo). */
  pedido_minimo_centavos: number;
  /** Tempo médio de preparo em minutos (null = não informado). */
  tempo_preparo_min: number | null;
  /** Chave pública do Mercado Pago do comerciante (para cartão online).
   *  É pública por desenho — o segredo (access token) fica no Vault do
   *  Supabase e NUNCA vem para o cliente. */
  mp_public_key: string | null;
  /** Taxa do Mercado Pago em % (ex.: 4,98) — definida pelo comerciante a
   *  partir da conta dele ("Seu negócio > Custos" no Mercado Pago).
   *  A taxa é cobrada do comércio, não do cliente; o cliente paga o
   *  mesmo total. Null = taxa não configurada (cartão online indisponível). */
  mp_taxa_percentual: number | null;
  /** Cartão online (Mercado Pago) ativo para este comércio? Só vale com
   *  public key + taxa + access token configurados (ver mp_token_configurado). */
  mp_ativo: boolean;
  /** O access token do Mercado Pago está configurado no Vault (admin)? */
  mp_access_token_configurado: boolean;
  /** O segredo do webhook do Mercado Pago está configurado no Vault (admin)?
   *  Sem ele, o pagamento por cartão não é confirmado automaticamente. */
  mp_webhook_secret_configurado: boolean;
  /** Plano de monetização do comerciante (configurável — ver lib/config.ts). */
  plano_status: PlanStatus;
  /** ISO date — até quando o plano está pago (assinatura mensal). */
  plano_ate: string | null;
}

export type PixKeyType = 'cpf' | 'cnpj' | 'telefone' | 'email' | 'aleatoria';

export type PlanStatus = 'trial' | 'ativo' | 'inadimplente' | 'isento';

/** Produto/serviço do catálogo do comerciante. Preço em CENTAVOS inteiros
 *  (nunca float para R$ — regra da casa). */
export interface Product {
  id: string;
  business_id: string;
  nome: string;
  descricao: string | null;
  /** Preço em centavos (ex.: 4500 = R$ 45,00). 0 = a combinar / sob consulta. */
  preco_centavos: number;
  foto_url: string | null;
  disponivel: boolean;
  criado_em: string;
  atualizado_em: string;
}

export type PaymentMethod = 'pix' | 'dinheiro_entrega' | 'cartao_entrega' | 'cartao_online';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix (na hora)',
  dinheiro_entrega: 'Dinheiro na entrega',
  cartao_entrega: 'Cartão na entrega',
  cartao_online: 'Cartão online (Mercado Pago)',
};

export interface OrderItem {
  product_id: string;
  nome: string;
  /** Preço unitário em centavos no momento do pedido (congelado). */
  preco_centavos: number;
  /** Preço original (antes da promoção) — quando houve promoção. */
  preco_original_centavos?: number | null;
  /** Id da promoção aplicada ao item (quando houve). */
  promocao_id?: string | null;
  quantidade: number;
}

export type OrderStatus =
  | 'enviado'
  | 'confirmado'
  | 'preparando'
  | 'a_caminho'
  | 'entregue'
  | 'cancelado'
  | 'em_disputa'
  | 'problema_na_entrega'
  | 'reembolsado';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  enviado: 'Enviado ao comércio',
  confirmado: 'Confirmado',
  preparando: 'Preparando',
  a_caminho: 'A caminho',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
  em_disputa: 'Em disputa (reclamação aberta)',
  problema_na_entrega: 'Problema na entrega',
  reembolsado: 'Reembolsado',
};

/** Pedido do morador ao comércio. O pedido chega ao comerciante pelo painel
 *  (e, no modo Supabase, fica no banco para o acerto); o registro serve para
 *  o comerciante/admin acompanhar e para a contabilidade de comissões. */
export interface Order {
  id: string;
  business_id: string;
  /** Dono do pedido (auth.uid() no Supabase). Pedido exige login. */
  customer_id: string | null;
  itens: OrderItem[];
  /** Total em centavos (soma dos itens). */
  total_centavos: number;
  /** Comissão do app em centavos, calculada pela configuração vigente
   *  (0 quando a monetização é por assinatura ou ainda não definida). */
  comissao_centavos: number;
  pagamento: PaymentMethod;
  /** Nome de quem pediu (para o comerciante identificar). */
  nome_cliente: string | null;
  /** Endereço de entrega ou "retirada no local". */
  entrega: string | null;
  observacao: string | null;
  /** Código Pix copia-e-cola gerado (só quando pagamento=pix). */
  pix_copia_cola: string | null;
  /** Mercado Pago: id da preferência de checkout (só cartao_online). */
  mp_preference_id: string | null;
  /** Mercado Pago: link do checkout (init_point) — reabrir o pagamento. */
  mp_init_point: string | null;
  /** Mercado Pago: id do pagamento (só cartao_online, após o retorno). */
  mp_payment_id: string | null;
  /** Mercado Pago: status do pagamento (approved/pending/rejected…). */
  mp_status: string | null;
  /** Cupom aplicado ao pedido (código) — quando houve desconto. */
  cupom_codigo?: string | null;
  /** Desconto do cupom em centavos (0 quando não houve cupom). */
  desconto_centavos?: number;
  /** Quando o cliente confirmou o recebimento (null = ainda não confirmou). */
  recebimento_confirmado_em?: string | null;
  status: OrderStatus;
  criado_em: string;
  atualizado_em: string;
}

/** Linha da linha do tempo do pedido (order_status_history). */
export interface OrderStatusHistory {
  id: number;
  order_id: string;
  status_anterior: string | null;
  status_novo: string;
  /** Detalhe de eventos que não são mudança de status (ex.: recebimento confirmado). */
  detalhe?: string | null;
  ator?: string | null;
  criado_em: string;
}

/** Mensagem do chat do pedido (cliente ↔ comerciante). Só texto (v1). */
export interface OrderMessage {
  id: number;
  order_id: string;
  sender_id: string;
  receiver_id: string;
  conteudo: string;
  lido: boolean;
  criado_em: string;
}

export type ComplaintCategory =
  | 'item_errado'
  | 'item_faltando'
  | 'atraso'
  | 'qualidade'
  | 'cancelamento'
  | 'pagamento'
  | 'endereco'
  | 'outro';

export const COMPLAINT_CATEGORY_LABELS: Record<ComplaintCategory, string> = {
  item_errado: 'Item errado',
  item_faltando: 'Item faltando',
  atraso: 'Atraso na entrega',
  qualidade: 'Qualidade ruim',
  cancelamento: 'Pedido cancelado',
  pagamento: 'Problema no pagamento',
  endereco: 'Endereço errado',
  outro: 'Outro',
};

/** Opção de resolução de uma reclamação (pré-definida por categoria). */
export type ComplaintResolutionOption =
  | 'devolver_valor'
  | 'cupom_desconto'
  | 'credito'
  | 'reenviar_item'
  | 'cancelar_sem_cobranca';

export const COMPLAINT_RESOLUTION_LABELS: Record<ComplaintResolutionOption, string> = {
  devolver_valor: 'Devolver o valor do item (com consentimento dos dois)',
  cupom_desconto: 'Cupom de desconto',
  credito: 'Crédito no app (para o próximo pedido)',
  reenviar_item: 'Reenviar o item',
  cancelar_sem_cobranca: 'Cancelar sem cobrança',
};

export type ComplaintStatus =
  | 'aberta'
  | 'em_analise'
  | 'aguardando_consentimento'
  | 'resolvida'
  | 'reaberta';

export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatus, string> = {
  aberta: 'Aberta — aguardando a resposta do comércio',
  em_analise: 'Em análise pelo comércio',
  aguardando_consentimento: 'Aguardando sua confirmação (devolução proposta)',
  resolvida: 'Resolvida',
  reaberta: 'Reaberta — aguardando a resposta do comércio',
};

/** Reclamação de um pedido. O comerciante decide (regra); o padrão automático
 *  por prazo (2h) é só a rede de segurança. O Manoel nunca media. */
export interface Complaint {
  id: string;
  order_id: string;
  business_id: string;
  customer_id: string;
  categoria: ComplaintCategory;
  descricao: string;
  foto_url: string | null;
  item_id: string | null;
  status: ComplaintStatus;
  status_anterior: string | null;
  reaberturas: number;
  prazo_resposta_ate: string;
  resolucao_opcao: ComplaintResolutionOption | null;
  resolucao_mensagem: string | null;
  resolucao_por: 'comerciante' | 'padrao' | null;
  resolved_at: string | null;
  cupom_id: string | null;
  consentimento_comerciante: boolean;
  consentimento_cliente: boolean;
  devolucao_valor_centavos: number | null;
  devolucao_forma: 'mp_estorno' | 'pix' | null;
  devolucao_status: 'nao_aplica' | 'pendente' | 'executada';
  devolucao_executada_em: string | null;
  criado_em: string;
}

export interface ComplaintEvent {
  id: number;
  complaint_id: string;
  evento: string;
  ator: string | null;
  detalhe: string | null;
  criado_em: string;
}

/** Cupom de desconto. NÃO retira dinheiro de ninguém — é um desconto no
 *  próximo pedido (o comerciante abre mão de parte da margem futura). */
export interface Coupon {
  id: string;
  codigo: string;
  customer_id: string;
  business_id: string | null;
  tipo: 'percentual' | 'fixo';
  valor_percentual: number | null;
  valor_centavos: number | null;
  validade: string;
  status: 'ativo' | 'usado' | 'expirado' | 'cancelado';
  usado_em: string | null;
  order_id_origem: string | null;
  complaint_id: string | null;
  criado_em: string;
}

/** Promoção de um produto/serviço do catálogo. */
export interface Promotion {
  id: string;
  product_id: string;
  business_id: string;
  tipo: 'percentual' | 'preco_fixo';
  desconto_percentual: number | null;
  preco_promocional_centavos: number | null;
  data_inicio: string;
  data_fim: string;
  limite: number | null;
  usados: number;
  ativo: boolean;
  criado_em: string;
}

/** Motoboy/entregador — modelo HÍBRIDO (decisão do Manoel, ~14:21).
 *  Dois tipos no mesmo cadastro: (a) entregador PRÓPRIO do comerciante
 *  (business_id = o comércio dele) e (b) motoboy do POOL (business_id
 *  NULL — disponível para pedidos de qualquer comércio). Nasce 'pendente'
 *  e precisa de APROVAÇÃO do admin — ninguém entra entregando sem
 *  aprovação (mesmo padrão do comerciante). */
export type CourierStatus = 'pendente' | 'aprovado' | 'rejeitado' | 'inativo';

export const COURIER_STATUS_LABELS: Record<CourierStatus, string> = {
  pendente: 'Aguardando aprovação',
  aprovado: 'Aprovado',
  rejeitado: 'Rejeitado',
  inativo: 'Inativo',
};

export type CourierVehicle = 'moto' | 'bicicleta' | 'carro' | 'outro';

export const COURIER_VEHICLE_LABELS: Record<CourierVehicle, string> = {
  moto: 'Moto',
  bicicleta: 'Bicicleta',
  carro: 'Carro',
  outro: 'Outro veículo',
};

export interface Courier {
  id: string;
  /** Dono do cadastro (auth.uid() — o motoboy entra com a própria conta). */
  user_id: string | null;
  nome: string;
  telefone: string | null;
  veiculo: CourierVehicle | null;
  placa: string | null;
  /** CNH, se aplicável (moto/carro). Opcional. */
  cnh: string | null;
  /** Chave Pix para receber as entregas. */
  pix_chave: string | null;
  /** NULL = pool; preenchido = entregador próprio daquele comércio. */
  business_id: string | null;
  cidade: string;
  status: CourierStatus;
  /** O motoboy liga/desliga quando está disponível para aceitar entregas. */
  disponivel: boolean;
  criado_em: string;
}

/** Entrega vinculada a um pedido (uma por pedido). O comerciante escolhe,
 *  por pedido: 'proprio' (designa um entregador dele — já nasce 'aceita')
 *  ou 'pool' (solicita um motoboy — nasce sem entregador, até alguém
 *  aceitar via claim_delivery). Máquina de estados validada por trigger:
 *  aguardando_entregador → aceita → retirado → a_caminho → entregue
 *  (qualquer estado → cancelado). Quando a entrega sai/entrega, o pedido
 *  acompanha (trigger sync_delivery_to_order). */
export type DeliveryType = 'proprio' | 'pool';

export type DeliveryStatus =
  | 'aguardando_entregador'
  | 'aceita'
  | 'retirado'
  | 'a_caminho'
  | 'entregue'
  | 'cancelado';

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  aguardando_entregador: 'Aguardando entregador',
  aceita: 'Aceita pelo entregador',
  retirado: 'Retirado no comércio',
  a_caminho: 'A caminho',
  entregue: 'Entregue',
  cancelado: 'Cancelada',
};

export interface Delivery {
  id: string;
  order_id: string;
  courier_id: string | null;
  business_id: string;
  tipo: DeliveryType;
  status: DeliveryStatus;
  /** Código de 4 dígitos da entrega (gerado no banco): o motoboy confirma
   *  a retirada e a entrega com ele; o cliente vê no detalhe do pedido. */
  codigo_retirada: string | null;
  retirado_em: string | null;
  entregue_em: string | null;
  criado_em: string;
}

/** Posição ao vivo do motoboy durante a entrega ativa (uma linha por
 *  entrega — a posição atual, apagada ao fim da entrega, LGPD). */
export interface CourierLocation {
  delivery_id: string;
  courier_id: string;
  latitude: number;
  longitude: number;
  precisao_m: number | null;
  atualizado_em: string;
}

/** Artigo da central de ajuda (help_articles). */
export interface HelpArticle {
  id: string;
  slug: string;
  titulo: string;
  conteudo: string;
  categoria: string;
  ordem: number;
}

/** Ticket de suporte (support_tickets). O atendimento é humano em v1 —
 *  o campo atendido_por já existe para o time de agentes de IA (futuro). */
export interface SupportTicket {
  id: string;
  user_id: string;
  business_id: string | null;
  assunto: string;
  mensagem: string;
  canal: 'app' | 'whatsapp' | 'email';
  status: 'aberto' | 'em_atendimento' | 'resolvido' | 'fechado';
  atendido_por: 'humano' | 'agente_ia';
  resposta: string | null;
  criado_em: string;
}

/** Assinatura de Web Push de um aparelho (push_subscriptions). */
export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  user_agent: string | null;
  criado_em: string;
}

/** Preço vigente de um produto (preco_vigente — servidor é a autoridade). */
export interface PrecoVigente {
  preco_centavos: number;
  preco_original_centavos: number;
  promocao_id: string | null;
}

/** Item do carrinho (só no aparelho, sem conta). */
export interface CartItem {
  product_id: string;
  business_id: string;
  nome: string;
  preco_centavos: number;
  quantidade: number;
}

export interface Business extends BusinessBase {
  /** Contadores locais (só no aparelho; sem dado pessoal — LGPD). */
  visualizacoes: number;
  cliques_whatsapp: number;
  criado_em: string;
  atualizado_em: string;
}

export interface Offer {
  id: string;
  business_id: string;
  titulo: string;
  descricao: string | null;
  foto_url: string | null;
  /** ISO date (AAAA-MM-DD). Expiração automática. */
  valida_ate: string;
  criado_em: string;
}

export interface BusinessEvent {
  id: string;
  titulo: string;
  /** Texto de exibição (ex.: "31 de dezembro de 2026", "meados de julho"). */
  data_texto: string;
  /** ISO date só quando a data é conhecida; null quando só se sabe o período. */
  data: string | null;
  descricao: string | null;
  local: string | null;
  business_id: string | null;
}

export interface Favorite {
  business_id: string;
  criado_em: string;
}

export type RegistrationStatus = 'pendente' | 'aprovado' | 'rejeitado';

/** Cadastro de comerciante (iFood — cadastro de parceiro): sem CNPJ
 *  obrigatório. Vira um Business com status 'pendente' até o admin
 *  aprovar. O cadastro EXIGE conta (login): o comércio fica vinculado
 *  ao usuário que cadastrou. */
export interface MerchantRegistration {
  id: string;
  /** Comércio criado por este cadastro (status 'pendente' até aprovar). */
  business_id: string;
  nome: string;
  categoria_id: string;
  /** Categoria nova sugerida pelo comerciante (marketplace aberto — qualquer
   *  tipo de negócio pode entrar). O admin cria a categoria ao aprovar. */
  categoria_sugerida: string | null;
  descricao: string | null;
  endereco: string | null;
  bairro: string | null;
  telefone: string | null;
  whatsapp: string | null;
  /** Chave Pix do comerciante (para receber por Pix). */
  pix_chave: string | null;
  pix_tipo: PixKeyType | null;
  horario_texto: string | null;
  nome_contato: string | null;
  /** CNPJ (opcional — o cadastro NÃO exige CNPJ). */
  cnpj: string | null;
  /** Entrega (iFood): o comércio entrega? */
  aceita_entrega: boolean;
  /** Retirada no local? */
  aceita_retirada: boolean;
  /** Taxa de entrega em centavos (0 = grátis / a combinar). */
  taxa_entrega_centavos: number;
  /** Pedido mínimo em centavos (0 = sem mínimo). */
  pedido_minimo_centavos: number;
  /** Tempo médio de preparo em minutos (null = não informado). */
  tempo_preparo_min: number | null;
  /** Chave pública do Mercado Pago (opcional — para cartão online). */
  mp_public_key: string | null;
  /** Taxa do Mercado Pago em % (obrigatória se informar a public key). */
  mp_taxa_percentual: number | null;
  status: RegistrationStatus;
  motivo_rejeicao: string | null;
  criado_em: string;
}

/** Categoria do diretório — vem do banco (semeada com CATEGORIES) e cresce:
 *  o admin cria categorias novas quando um comerciante sugere um tipo novo
 *  (marketplace aberto). */
export interface CategoryRecord {
  id: string;
  nome: string;
  icone: string;
  ordem: number;
}

export const CATEGORIES: Category[] = [
  { id: 'padaria_lanchonete', nome: 'Padarias & Lanchonetes', icone: 'bread', ordem: 1 },
  { id: 'mercado_mercearia', nome: 'Mercados & Mercearias', icone: 'cart', ordem: 2 },
  { id: 'farmacia', nome: 'Farmácias', icone: 'cross', ordem: 3 },
  { id: 'restaurante_bar_pizzaria', nome: 'Restaurantes, Bares & Pizzarias', icone: 'plate', ordem: 4 },
  { id: 'beleza_barbearia', nome: 'Beleza & Barbearia', icone: 'scissors', ordem: 5 },
  { id: 'posto_gasolina', nome: 'Posto de Gasolina', icone: 'fuel', ordem: 6 },
  { id: 'servicos', nome: 'Comércio & Serviços', icone: 'wrench', ordem: 7 },
  { id: 'turismo', nome: 'Turismo & Hospedagem', icone: 'star', ordem: 8 },
  { id: 'utilidade_publica', nome: 'Utilidade Pública', icone: 'pin', ordem: 9 },
  // Categoria genérica para "outro tipo" no cadastro — o comerciante informa
  // o tipo (categoria_sugerida) e o admin cria a categoria certa na aprovação.
  { id: 'outros', nome: 'Outros comércios', icone: 'pin', ordem: 10 },
];

export function categoryById(id: string): Category | undefined {
  return CATEGORIES.find((c) => c.id === id);
}

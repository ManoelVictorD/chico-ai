// Repositório — o contrato de dados do Chico Aí. UMA implementação:
// SupabaseRepository (Postgres + RLS), o back-end de produção (free tier).
// O app é online e EXIGE o Supabase: sem VITE_SUPABASE_URL +
// VITE_SUPABASE_ANON_KEY, o app mostra a tela de "configuração pendente"
// e não chama o repositório.
//
// As telas chamam SEMPRE esta interface (via src/api/directory.ts) — nunca
// o Supabase direto.
// Regra de segurança: o total do pedido é SEMPRE calculado no servidor
// (função place_order), nunca aceito do cliente.

import type {
  Business,
  BusinessEvent,
  CartItem,
  CategoryRecord,
  Complaint,
  ComplaintCategory,
  ComplaintEvent,
  ComplaintResolutionOption,
  Coupon,
  Courier,
  CourierLocation,
  Delivery,
  DeliveryStatus,
  DeliveryType,
  HelpArticle,
  MerchantRegistration,
  Offer,
  Order,
  OrderMessage,
  OrderStatus,
  OrderStatusHistory,
  PaymentMethod,
  PrecoVigente,
  Product,
  Promotion,
  PushSubscriptionRecord,
  SupportTicket,
} from '../lib/types';
import type { CourierInput, MerchantRegistrationInput, OfferInput } from './validation';

export interface PlaceOrderInput {
  businessId: string;
  items: CartItem[];
  pagamento: PaymentMethod;
  nomeCliente: string | null;
  entrega: string | null;
  observacao: string | null;
  /** Retirada no local (true) ou entrega (false, padrão). A taxa de
   *  entrega é lida do comércio no SERVIDOR — nunca aceita do cliente. */
  retirada?: boolean;
  /** Código do cupom de desconto (opcional). Validado no SERVIDOR
   *  (place_order) — nunca aceitar um desconto que o cliente inventou. */
  cupomCodigo?: string | null;
}

export interface PlaceOrderResult {
  order: Order;
  /** Código Pix copia-e-cola (só quando pagamento=pix e o comércio tem chave). */
  pixCopiaCola: string | null;
}

export interface ProductInput {
  nome: string;
  descricao?: string;
  precoCentavos: number;
  fotoUrl?: string | null;
}

export interface RepoStats {
  totalAtivos: number;
  totalPendentes: number;
  totalOfertasAtivas: number;
  totalFavoritos: number;
  totalCliquesWhatsapp: number;
  totalVisualizacoes: number;
  totalPedidos: number;
  totalComissoesCentavos: number;
  porCategoria: { categoria_id: string; total: number }[];
}
export interface DirectoryRepository {
  readonly mode: 'supabase';

  // Diretório (morador)
  listActiveBusinesses(): Promise<Business[]>;
  listBusinessesByCategory(categoryId: string): Promise<Business[]>;
  searchDirectory(query: string): Promise<Business[]>;
  listOpenNow(now?: Date): Promise<Business[]>;
  getBusiness(id: string): Promise<Business | undefined>;
  recordView(id: string): Promise<void>;
  recordWhatsappClick(id: string): Promise<void>;
  listCategories(): Promise<CategoryRecord[]>;

  // Ofertas
  listActiveOffers(): Promise<{ offer: Offer; business: Business }[]>;
  listOffersOfBusiness(businessId: string): Promise<Offer[]>;
  addOffer(businessId: string, input: OfferInput): Promise<Offer>;

  // Catálogo (marketplace)
  listProductsOfBusiness(businessId: string, onlyAvailable?: boolean): Promise<Product[]>;
  addProduct(businessId: string, input: ProductInput): Promise<Product>;
  updateProduct(productId: string, patch: Partial<ProductInput & { disponivel: boolean }>): Promise<void>;
  deleteProduct(productId: string): Promise<void>;

  // Pedidos (marketplace)
  placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult>;
  listOrdersOfBusiness(businessId: string): Promise<Order[]>;
  listMyOrders(): Promise<Order[]>;
  getOrder(orderId: string): Promise<Order | null>;
  updateOrderStatus(orderId: string, status: OrderStatus): Promise<void>;
  /** Linha do tempo do pedido (histórico de status + confirmações). */
  listOrderStatusHistory(orderId: string): Promise<OrderStatusHistory[]>;
  /** Cliente confirma o recebimento (só quando o pedido está 'entregue'). */
  confirmReceipt(orderId: string): Promise<void>;

  // Chat do pedido (cliente ↔ comerciante, só texto, tempo real).
  listOrderMessages(orderId: string): Promise<OrderMessage[]>;
  sendOrderMessage(orderId: string, receiverId: string, conteudo: string): Promise<OrderMessage>;
  markMessagesAsRead(orderId: string): Promise<void>;
  /** Id da outra parte do chat do pedido (017 — chat_partner_id): o cliente
   *  recebe o id do dono do comércio; o comerciante, o id do cliente.
   *  Null quando quem chama não é parte do pedido. */
  getChatPartnerId(orderId: string): Promise<string | null>;

  // Reclamações (o comerciante decide; o padrão automático é a exceção).
  openComplaint(orderId: string, categoria: ComplaintCategory, descricao: string, fotoUrl?: string | null, itemId?: string | null): Promise<string>;
  /** Sobe a foto da reclamação no bucket 'fotos' (público, só autenticado
   *  escreve — mesmo padrão das fotos de comércio) e devolve a URL pública
   *  para guardar em foto_url. Arquivo de imagem, até 5 MB. */
  uploadComplaintPhoto(file: File, orderId: string): Promise<string>;
  /** Opções pré-definidas de resolução para a categoria (servidor). */
  complaintOptions(categoria: ComplaintCategory): Promise<ComplaintResolutionOption[]>;
  resolveComplaint(complaintId: string, opcao: ComplaintResolutionOption, mensagem?: string | null, valorCentavos?: number | null): Promise<void>;
  confirmComplaintRefund(complaintId: string): Promise<void>;
  rejectComplaintRefund(complaintId: string): Promise<void>;
  reopenComplaint(complaintId: string, comentario?: string | null): Promise<void>;
  confirmRefundSent(complaintId: string, comprovante?: string | null): Promise<void>;
  listMyComplaints(): Promise<Complaint[]>;
  listComplaintsOfBusiness(businessId: string): Promise<Complaint[]>;
  listComplaintEvents(complaintId: string): Promise<ComplaintEvent[]>;

  // Cupons (desconto — nunca retira dinheiro de ninguém).
  listMyCoupons(): Promise<Coupon[]>;
  listCouponsOfBusiness(businessId: string): Promise<Coupon[]>;

  // Promoções (desconto % ou preço fixo, com início/fim e limite).
  listPromotionsOfBusiness(businessId: string): Promise<Promotion[]>;
  listActivePromotionsOfProduct(productId: string): Promise<Promotion[]>;
  /** Promoções ativas de um comércio, com o nome do produto (para a seção de promoções do catálogo). */
  listActivePromotionsOfBusiness(businessId: string): Promise<{ promotion: Promotion; productName: string }[]>;
  /** Todas as promoções ativas da cidade, com produto e comércio (para a página de ofertas). */
  listActivePromotions(): Promise<{ promotion: Promotion; productName: string; business: Business }[]>;
  addPromotion(businessId: string, input: {
    productId: string;
    tipo: 'percentual' | 'preco_fixo';
    descontoPercentual?: number | null;
    precoPromocionalCentavos?: number | null;
    dataInicio: string;
    dataFim: string;
    limite?: number | null;
  }): Promise<Promotion>;
  setPromotionActive(promotionId: string, ativo: boolean): Promise<void>;
  deletePromotion(promotionId: string): Promise<void>;
  /** Preço vigente do produto no SERVIDOR (promocional se válido, senão o normal). */
  getPrecoVigente(productId: string): Promise<PrecoVigente>;

  // Ajuda e suporte (artigos + tickets; atendimento humano em v1).
  listHelpArticles(): Promise<HelpArticle[]>;
  createSupportTicket(assunto: string, mensagem: string, canal: 'app' | 'whatsapp' | 'email', businessId?: string | null): Promise<SupportTicket>;
  listMySupportTickets(): Promise<SupportTicket[]>;

  // Push (Web Push gratuito — Android/desktop; iOS só no PWA instalado 16.4+).
  savePushSubscription(subscription: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null }): Promise<void>;
  listMyPushSubscriptions(): Promise<PushSubscriptionRecord[]>;
  removePushSubscription(endpoint: string): Promise<void>;

  // Motoboys / entregas (modelo híbrido — decisão do Manoel, ~14:21).
  // O motoboy se cadastra (nasce 'pendente', admin aprova); o comerciante
  // escolhe por pedido (próprio ou pool); o motoboy do pool aceita via
  // claim_delivery (atômico). RLS + triggers travam o resto no banco.
  submitCourierRegistration(input: CourierInput): Promise<Courier>;
  /** Cadastro de entregador do usuário logado (ou null, se não cadastrou). */
  listMyCourier(): Promise<Courier | null>;
  /** Entregadores vinculados a um comércio (os próprios dele). */
  listCouriersOfBusiness(businessId: string): Promise<Courier[]>;
  /** Cadastros de motoboy aguardando aprovação (admin). */
  listPendingCouriers(): Promise<Courier[]>;
  /** Todos os motoboys (admin — para vincular um motoboy do pool a um comércio). */
  listAllCouriers(): Promise<Courier[]>;
  approveCourier(id: string): Promise<void>;
  rejectCourier(id: string): Promise<void>;
  /** O motoboy liga/desliga a disponibilidade (só aprovado aceita entrega). */
  setCourierAvailable(id: string, disponivel: boolean): Promise<void>;
  /** Admin vincula/desvincula um motoboy a um comércio (businessId null = pool). */
  linkCourierToBusiness(id: string, businessId: string | null): Promise<void>;
  /** Entregas do pool aguardando um motoboy (só o aprovado vê — policy 009). */
  listPoolDeliveriesAvailable(): Promise<Delivery[]>;
  /** Entregas do motoboy logado. */
  listMyDeliveries(): Promise<Delivery[]>;
  /** Entregas de um comércio. */
  listDeliveriesOfBusiness(businessId: string): Promise<Delivery[]>;
  /** Entrega de um pedido (ou null, se o comerciante ainda não escolheu). */
  getDeliveryOfOrder(orderId: string): Promise<Delivery | null>;
  createDelivery(orderId: string, businessId: string, tipo: DeliveryType, courierId?: string | null): Promise<Delivery>;
  claimDelivery(deliveryId: string): Promise<void>;
  updateDeliveryStatus(deliveryId: string, status: DeliveryStatus): Promise<void>;
  cancelDelivery(deliveryId: string): Promise<void>;
  /** Posição ao vivo do motoboy durante a entrega ativa (GPS — só durante
   *  a entrega; o trigger apaga ao fim. Uma linha por entrega). */
  sendCourierLocation(
    deliveryId: string,
    courierId: string,
    latitude: number,
    longitude: number,
    precisaoM?: number | null,
  ): Promise<void>;
  /** Posição atual do motoboy da entrega (null = sem posição agora). */
  getCourierLocation(deliveryId: string): Promise<CourierLocation | null>;
  /** Retirada confirmada com o código de 4 dígitos (motoboy). */
  confirmPickup(deliveryId: string, codigo: string): Promise<void>;
  /** Entrega confirmada com o código de 4 dígitos (motoboy). */
  confirmDelivery(deliveryId: string, codigo: string): Promise<void>;

  // Favoritos
  listFavorites(): Promise<Business[]>;
  isFavorite(businessId: string): Promise<boolean>;
  toggleFavorite(businessId: string): Promise<boolean>;

  // Comerciante
  submitMerchantRegistration(input: MerchantRegistrationInput): Promise<MerchantRegistration>;
  /** Comércios do usuário logado (dono). Exige login. */
  listMyBusinesses(): Promise<Business[]>;

  // Admin
  listPendingBusinesses(): Promise<Business[]>;
  listPendingRegistrations(): Promise<MerchantRegistration[]>;
  approveBusiness(id: string): Promise<void>;
  rejectBusiness(id: string, motivo: string): Promise<void>;
  updateBusiness(
    id: string,
    patch: Partial<
      Pick<
        Business,
        | 'nome'
        | 'descricao'
        | 'endereco'
        | 'bairro'
        | 'telefone'
        | 'whatsapp'
        | 'instagram'
        | 'facebook'
        | 'website'
        | 'categoria_id'
        | 'horario'
        | 'pix_chave'
        | 'pix_tipo'
        | 'foto_url'
        | 'cnpj'
        | 'aceita_entrega'
        | 'aceita_retirada'
        | 'taxa_entrega_centavos'
        | 'pedido_minimo_centavos'
        | 'tempo_preparo_min'
        | 'mp_public_key'
        | 'mp_taxa_percentual'
        | 'mp_ativo'
      >
    >,
  ): Promise<void>;
  addCategory(nome: string, icone?: string): Promise<CategoryRecord>;
  listEvents(): Promise<BusinessEvent[]>;

  // Métricas (agregadas, anônimas)
  getStats(): Promise<RepoStats>;
}

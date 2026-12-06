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
  MerchantRegistration,
  Offer,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
} from '../lib/types';
import type { MerchantRegistrationInput, OfferInput } from './validation';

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
  updateOrderStatus(orderId: string, status: OrderStatus): Promise<void>;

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

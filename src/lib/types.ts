// Tipos do Chico Aí — espelham a especificação (seção 5) e o seed.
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

export interface BusinessSeed {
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
  /** Texto original do levantamento (para conferência). */
  horario_original: string | null;
  foto_url: string | null;
  verificado: boolean;
  status: BusinessStatus;
  fonte: string | null;
  /** Nota do levantamento (ex.: divergência a confirmar em campo). */
  observacao: string | null;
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

export type PaymentMethod = 'pix' | 'dinheiro_entrega' | 'cartao_entrega';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix (na hora)',
  dinheiro_entrega: 'Dinheiro na entrega',
  cartao_entrega: 'Cartão na entrega',
};

export interface OrderItem {
  product_id: string;
  nome: string;
  /** Preço unitário em centavos no momento do pedido (congelado). */
  preco_centavos: number;
  quantidade: number;
}

export type OrderStatus = 'enviado' | 'confirmado' | 'preparando' | 'a_caminho' | 'entregue' | 'cancelado';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  enviado: 'Enviado ao comércio',
  confirmado: 'Confirmado',
  preparando: 'Preparando',
  a_caminho: 'A caminho',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
};

/** Pedido do morador ao comércio. O pedido chega ao comerciante pelo painel
 *  (e, no modo Supabase, fica no banco para o acerto); o registro serve para
 *  o comerciante/admin acompanhar e para a contabilidade de comissões. */
export interface Order {
  id: string;
  business_id: string;
  /** Dono do pedido (auth.uid() no Supabase; null no modo local / convidado). */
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
  status: OrderStatus;
  criado_em: string;
  atualizado_em: string;
}

/** Item do carrinho (só no aparelho, sem conta). */
export interface CartItem {
  product_id: string;
  business_id: string;
  nome: string;
  preco_centavos: number;
  quantidade: number;
}

export interface Business extends BusinessSeed {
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

/** Cadastro de comerciante (C1): sem CNPJ obrigatório. Vira um Business
 *  com status 'pendente' até o admin aprovar (A1). */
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

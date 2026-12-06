// Repositório SUPABASE (Postgres + RLS) — o ÚNICO back-end do Chico Aí
// (free tier). Ativo sempre — o app é online e exige o Supabase.
// SEGURANÇA: o cliente usa SÓ a anon key; a proteção é o RLS (migrações
// 001_init.sql + 002_perfil_mercadopago.sql). O total do pedido é
// calculado no SERVIDOR (função place_order) — o cliente nunca define
// o total. A service_role key NUNCA entra aqui.

import { getSupabase } from '../lib/supabase';
import { buildPixPayload } from '../lib/pix';
import { isOpenNow } from '../lib/hours';
import { searchBusinesses } from '../lib/search';
import { CATEGORIES, type Business, type BusinessEvent, type CategoryRecord, type Complaint, type ComplaintCategory, type ComplaintEvent, type ComplaintResolutionOption, type Coupon, type Courier, type CourierLocation, type Delivery, type DeliveryStatus, type DeliveryType, type HelpArticle, type MerchantRegistration, type Offer, type Order, type OrderMessage, type OrderStatus, type OrderStatusHistory, type PrecoVigente, type Product, type Promotion, type PushSubscriptionRecord, type SupportTicket } from '../lib/types';
import { courierSchema, formatPhoneE164, merchantRegistrationSchema, offerSchema, productSchema, type CourierInput, type MerchantRegistrationInput, type OfferInput, type ProductInput as ProductValidationInput } from './validation';
import type { DirectoryRepository, PlaceOrderInput, PlaceOrderResult, ProductInput } from './repository';
import type { SupabaseClient } from '@supabase/supabase-js';

function mustClient(): SupabaseClient {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.');
  return client;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function toBusiness(row: Record<string, unknown>): Business {
  return {
    id: row.id as string,
    nome: row.nome as string,
    categoria_id: row.categoria_id as string,
    descricao: (row.descricao as string | null) ?? null,
    endereco: (row.endereco as string | null) ?? null,
    bairro: (row.bairro as string | null) ?? null,
    cep: (row.cep as string | null) ?? null,
    latitude: (row.latitude as number | null) ?? null,
    longitude: (row.longitude as number | null) ?? null,
    place_id: (row.place_id as string | null) ?? null,
    telefone: (row.telefone as string | null) ?? null,
    whatsapp: (row.whatsapp as string | null) ?? null,
    instagram: (row.instagram as string | null) ?? null,
    facebook: (row.facebook as string | null) ?? null,
    website: (row.website as string | null) ?? null,
    pix_chave: (row.pix_chave as string | null) ?? null,
    pix_tipo: (row.pix_tipo as Business['pix_tipo']) ?? null,
    horario: (row.horario as Business['horario']) ?? null,
    horario_original: (row.horario_original as string | null) ?? null,
    foto_url: (row.foto_url as string | null) ?? null,
    verificado: Boolean(row.verificado),
    status: row.status as Business['status'],
    plano_status: (row.plano_status as Business['plano_status']) ?? 'trial',
    plano_ate: (row.plano_ate as string | null) ?? null,
    fonte: (row.fonte as string | null) ?? null,
    observacao: (row.observacao as string | null) ?? null,
    cnpj: (row.cnpj as string | null) ?? null,
    aceita_entrega: row.aceita_entrega !== false,
    aceita_retirada: row.aceita_retirada !== false,
    taxa_entrega_centavos: (row.taxa_entrega_centavos as number) ?? 0,
    pedido_minimo_centavos: (row.pedido_minimo_centavos as number) ?? 0,
    tempo_preparo_min: (row.tempo_preparo_min as number | null) ?? null,
    mp_public_key: (row.mp_public_key as string | null) ?? null,
    mp_taxa_percentual: (row.mp_taxa_percentual as number | null) ?? null,
    mp_ativo: Boolean(row.mp_ativo),
    // O access token NUNCA vem para o cliente — só se ele está configurado.
    mp_access_token_configurado: Boolean(row.mp_access_token_vault_id),
    mp_webhook_secret_configurado: Boolean(row.mp_webhook_secret_vault_id),
    visualizacoes: (row.visualizacoes as number) ?? 0,
    cliques_whatsapp: (row.cliques_whatsapp as number) ?? 0,
    criado_em: row.created_at as string,
    atualizado_em: row.updated_at as string,
  };
}

function toProduct(row: Record<string, unknown>): Product {
  return {
    id: row.id as string,
    business_id: row.business_id as string,
    nome: row.nome as string,
    descricao: (row.descricao as string | null) ?? null,
    preco_centavos: row.preco_centavos as number,
    foto_url: (row.foto_url as string | null) ?? null,
    disponivel: Boolean(row.disponivel),
    criado_em: row.created_at as string,
    atualizado_em: row.updated_at as string,
  };
}

function toOffer(row: Record<string, unknown>): Offer {
  return {
    id: row.id as string,
    business_id: row.business_id as string,
    titulo: row.titulo as string,
    descricao: (row.descricao as string | null) ?? null,
    foto_url: (row.foto_url as string | null) ?? null,
    valida_ate: row.valida_ate as string,
    criado_em: row.created_at as string,
  };
}

function toOrder(row: Record<string, unknown>): Order {
  return {
    id: row.id as string,
    business_id: row.business_id as string,
    customer_id: (row.customer_id as string | null) ?? null,
    itens: (row.itens as Order['itens']) ?? [],
    total_centavos: row.total_centavos as number,
    comissao_centavos: row.comissao_centavos as number,
    pagamento: row.pagamento as Order['pagamento'],
    nome_cliente: (row.nome_cliente as string | null) ?? null,
    entrega: (row.entrega as string | null) ?? null,
    observacao: (row.observacao as string | null) ?? null,
    pix_copia_cola: (row.pix_copia_cola as string | null) ?? null,
    mp_preference_id: (row.mp_preference_id as string | null) ?? null,
    mp_init_point: (row.mp_init_point as string | null) ?? null,
    mp_payment_id: (row.mp_payment_id as string | null) ?? null,
    mp_status: (row.mp_status as string | null) ?? null,
    cupom_codigo: (row.cupom_codigo as string | null) ?? null,
    desconto_centavos: (row.desconto_centavos as number) ?? 0,
    recebimento_confirmado_em: (row.recebimento_confirmado_em as string | null) ?? null,
    status: row.status as Order['status'],
    criado_em: row.created_at as string,
    atualizado_em: row.updated_at as string,
  };
}

function toComplaint(row: Record<string, unknown>): Complaint {
  return {
    id: row.id as string,
    order_id: row.order_id as string,
    business_id: row.business_id as string,
    customer_id: row.customer_id as string,
    categoria: row.categoria as Complaint['categoria'],
    descricao: row.descricao as string,
    foto_url: (row.foto_url as string | null) ?? null,
    item_id: (row.item_id as string | null) ?? null,
    status: row.status as Complaint['status'],
    status_anterior: (row.status_anterior as string | null) ?? null,
    reaberturas: (row.reaberturas as number) ?? 0,
    prazo_resposta_ate: row.prazo_resposta_ate as string,
    resolucao_opcao: (row.resolucao_opcao as Complaint['resolucao_opcao']) ?? null,
    resolucao_mensagem: (row.resolucao_mensagem as string | null) ?? null,
    resolucao_por: (row.resolucao_por as Complaint['resolucao_por']) ?? null,
    resolved_at: (row.resolved_at as string | null) ?? null,
    cupom_id: (row.cupom_id as string | null) ?? null,
    consentimento_comerciante: Boolean(row.consentimento_comerciante),
    consentimento_cliente: Boolean(row.consentimento_cliente),
    devolucao_valor_centavos: (row.devolucao_valor_centavos as number | null) ?? null,
    devolucao_forma: (row.devolucao_forma as Complaint['devolucao_forma']) ?? null,
    devolucao_status: row.devolucao_status as Complaint['devolucao_status'],
    devolucao_executada_em: (row.devolucao_executada_em as string | null) ?? null,
    criado_em: row.created_at as string,
  };
}

function toCoupon(row: Record<string, unknown>): Coupon {
  return {
    id: row.id as string,
    codigo: row.codigo as string,
    customer_id: row.customer_id as string,
    business_id: (row.business_id as string | null) ?? null,
    tipo: row.tipo as Coupon['tipo'],
    valor_percentual: (row.valor_percentual as number | null) ?? null,
    valor_centavos: (row.valor_centavos as number | null) ?? null,
    validade: row.validade as string,
    status: row.status as Coupon['status'],
    usado_em: (row.usado_em as string | null) ?? null,
    order_id_origem: (row.order_id_origem as string | null) ?? null,
    complaint_id: (row.complaint_id as string | null) ?? null,
    criado_em: row.created_at as string,
  };
}

function toPromotion(row: Record<string, unknown>): Promotion {
  return {
    id: row.id as string,
    product_id: row.product_id as string,
    business_id: row.business_id as string,
    tipo: row.tipo as Promotion['tipo'],
    desconto_percentual: (row.desconto_percentual as number | null) ?? null,
    preco_promocional_centavos: (row.preco_promocional_centavos as number | null) ?? null,
    data_inicio: row.data_inicio as string,
    data_fim: row.data_fim as string,
    limite: (row.limite as number | null) ?? null,
    usados: (row.usados as number) ?? 0,
    ativo: Boolean(row.ativo),
    criado_em: row.created_at as string,
  };
}

function toCourier(row: Record<string, unknown>): Courier {
  return {
    id: row.id as string,
    user_id: (row.user_id as string | null) ?? null,
    nome: row.nome as string,
    telefone: (row.telefone as string | null) ?? null,
    veiculo: (row.veiculo as Courier['veiculo']) ?? null,
    placa: (row.placa as string | null) ?? null,
    cnh: (row.cnh as string | null) ?? null,
    pix_chave: (row.pix_chave as string | null) ?? null,
    business_id: (row.business_id as string | null) ?? null,
    cidade: (row.cidade as string) ?? 'Francisco Dumont',
    status: row.status as Courier['status'],
    disponivel: Boolean(row.disponivel),
    criado_em: row.created_at as string,
  };
}

function toDelivery(row: Record<string, unknown>): Delivery {
  return {
    id: row.id as string,
    order_id: row.order_id as string,
    courier_id: (row.courier_id as string | null) ?? null,
    business_id: row.business_id as string,
    tipo: row.tipo as Delivery['tipo'],
    status: row.status as Delivery['status'],
    codigo_retirada: (row.codigo_retirada as string | null) ?? null,
    retirado_em: (row.retirado_em as string | null) ?? null,
    entregue_em: (row.entregue_em as string | null) ?? null,
    criado_em: row.created_at as string,
  };
}

function toCategory(row: Record<string, unknown>): CategoryRecord {
  return {
    id: row.id as string,
    nome: row.nome as string,
    icone: row.icone as string,
    ordem: row.ordem as number,
  };
}

export class SupabaseRepository implements DirectoryRepository {
  readonly mode = 'supabase' as const;

  private client(): SupabaseClient {
    return mustClient();
  }

  async listActiveBusinesses(): Promise<Business[]> {
    const { data, error } = await this.client()
      .from('businesses')
      .select('*')
      .eq('status', 'ativo')
      .order('nome', { ascending: true });
    if (error) throw new Error(`Falha ao listar comércios: ${error.message}`);
    return (data ?? []).map(toBusiness);
  }

  async listBusinessesByCategory(categoryId: string): Promise<Business[]> {
    const { data, error } = await this.client()
      .from('businesses')
      .select('*')
      .eq('status', 'ativo')
      .eq('categoria_id', categoryId)
      .order('nome', { ascending: true });
    if (error) throw new Error(`Falha ao listar categoria: ${error.message}`);
    return (data ?? []).map(toBusiness);
  }

  async searchDirectory(query: string): Promise<Business[]> {
    const active = await this.listActiveBusinesses();
    // Busca feita no cliente sobre o diretório público (pequeno: ~7 mil hab.).
    // O servidor já filtrou status='ativo' via RLS; o texto é filtrado aqui.
    return searchBusinesses(active, CATEGORIES, query);
  }

  async listOpenNow(now: Date = new Date()): Promise<Business[]> {
    const active = await this.listActiveBusinesses();
    return active.filter((b) => isOpenNow(b.horario, now));
  }

  async getBusiness(id: string): Promise<Business | undefined> {
    const { data, error } = await this.client()
      .from('businesses')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(`Falha ao buscar comércio: ${error.message}`);
    return data ? toBusiness(data as Record<string, unknown>) : undefined;
  }

  async recordView(id: string): Promise<void> {
    // Contador local de visualização: incrementa via RPC segura (sem expor
    // escrita livre). Em v1, usa update com incremento — o RLS permite só
    // o dono/admin escrever; o contador é atualizado por função abaixo.
    // (Se o RLS bloquear, o erro é ignorado: métrica não pode quebrar o app.)
    try {
      const { error } = await this.client().rpc('increment_business_counter', {
        p_business_id: id,
        p_campo: 'visualizacoes',
      });
      if (error) throw error;
    } catch {
      // Métrica é best-effort no modo Supabase (o contador exato vive no admin).
    }
  }

  async recordWhatsappClick(id: string): Promise<void> {
    try {
      const { error } = await this.client().rpc('increment_business_counter', {
        p_business_id: id,
        p_campo: 'cliques_whatsapp',
      });
      if (error) throw error;
    } catch {
      // Best-effort, como recordView.
    }
  }

  async listCategories(): Promise<CategoryRecord[]> {
    const { data, error } = await this.client()
      .from('categories')
      .select('*')
      .order('ordem', { ascending: true });
    if (error) throw new Error(`Falha ao listar categorias: ${error.message}`);
    return (data ?? []).map(toCategory);
  }

  async listActiveOffers(): Promise<{ offer: Offer; business: Business }[]> {
    const today = new Date().toISOString().slice(0, 10);
    const { data, error } = await this.client()
      .from('offers')
      .select('*, businesses(*)')
      .gte('valida_ate', today)
      .order('valida_ate', { ascending: true });
    if (error) throw new Error(`Falha ao listar ofertas: ${error.message}`);
    const out: { offer: Offer; business: Business }[] = [];
    for (const row of data ?? []) {
      const biz = (row as Record<string, unknown>).businesses as Record<string, unknown> | null;
      if (biz && biz.status === 'ativo') {
        out.push({ offer: toOffer(row as Record<string, unknown>), business: toBusiness(biz) });
      }
    }
    return out;
  }

  async listOffersOfBusiness(businessId: string): Promise<Offer[]> {
    const today = new Date().toISOString().slice(0, 10);
    const { data, error } = await this.client()
      .from('offers')
      .select('*')
      .eq('business_id', businessId)
      .gte('valida_ate', today)
      .order('valida_ate', { ascending: true });
    if (error) throw new Error(`Falha ao listar ofertas: ${error.message}`);
    return (data ?? []).map((r) => toOffer(r as Record<string, unknown>));
  }

  async addOffer(businessId: string, input: OfferInput): Promise<Offer> {
    const parsed = offerSchema.parse(input);
    const id = `OF-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { data, error } = await this.client()
      .from('offers')
      .insert({
        id,
        business_id: businessId,
        titulo: parsed.titulo,
        descricao: parsed.descricao || null,
        valida_ate: parsed.valida_ate,
      })
      .select()
      .single();
    if (error) throw new Error(`Falha ao publicar oferta: ${error.message}`);
    return toOffer(data as Record<string, unknown>);
  }

  async listProductsOfBusiness(businessId: string, onlyAvailable = true): Promise<Product[]> {
    let q = this.client().from('products').select('*').eq('business_id', businessId);
    if (onlyAvailable) q = q.eq('disponivel', true);
    const { data, error } = await q.order('nome', { ascending: true });
    if (error) throw new Error(`Falha ao listar produtos: ${error.message}`);
    return (data ?? []).map((r) => toProduct(r as Record<string, unknown>));
  }

  async addProduct(businessId: string, input: ProductInput): Promise<Product> {
    const parsed = productSchema.parse({
      nome: input.nome,
      descricao: input.descricao ?? '',
      preco_centavos: input.precoCentavos,
    } as ProductValidationInput);
    const id = `PR-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { data, error } = await this.client()
      .from('products')
      .insert({
        id,
        business_id: businessId,
        nome: parsed.nome,
        descricao: parsed.descricao || null,
        preco_centavos: parsed.preco_centavos,
        foto_url: input.fotoUrl ?? null,
        disponivel: true,
      })
      .select()
      .single();
    if (error) throw new Error(`Falha ao adicionar produto: ${error.message}`);
    return toProduct(data as Record<string, unknown>);
  }

  async updateProduct(
    productId: string,
    patch: Partial<ProductInput & { disponivel: boolean }>,
  ): Promise<void> {
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.nome !== undefined) update.nome = patch.nome;
    if (patch.descricao !== undefined) update.descricao = patch.descricao;
    if (patch.precoCentavos !== undefined) {
      if (patch.precoCentavos < 0) throw new Error('Preço inválido.');
      update.preco_centavos = patch.precoCentavos;
    }
    if (patch.fotoUrl !== undefined) update.foto_url = patch.fotoUrl;
    if (patch.disponivel !== undefined) update.disponivel = patch.disponivel;
    const { error } = await this.client().from('products').update(update).eq('id', productId);
    if (error) throw new Error(`Falha ao atualizar produto: ${error.message}`);
  }

  async deleteProduct(productId: string): Promise<void> {
    const { error } = await this.client().from('products').delete().eq('id', productId);
    if (error) throw new Error(`Falha ao remover produto: ${error.message}`);
  }

  async placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
    if (!input.items || input.items.length === 0) {
      throw new Error('O pedido precisa de ao menos um item.');
    }
    const business = await this.getBusiness(input.businessId);
    if (!business) throw new Error('Comércio não encontrado.');
    if (business.status !== 'ativo') throw new Error('Comércio não está ativo.');

    // O total é calculado no SERVIDOR (função place_order): o cliente envia
    // só product_id + quantidade; o servidor busca os preços e soma.
    const itens = input.items.map((it) => ({
      product_id: it.product_id,
      quantidade: it.quantidade,
    }));
    const { data, error } = await this.client().rpc('place_order', {
      p_business_id: input.businessId,
      p_itens: itens,
      p_pagamento: input.pagamento,
      p_nome_cliente: input.nomeCliente,
      p_entrega: input.entrega,
      p_observacao: input.observacao,
      p_pix_copia_cola: null,
      p_retirada: input.retirada ?? false,
      p_cupom_codigo: input.cupomCodigo ?? null,
    });
    if (error) throw new Error(`Falha ao enviar pedido: ${error.message}`);
    const orderId = data as string;
    const { data: orderRow, error: orderError } = await this.client()
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();
    if (orderError || !orderRow) {
      throw new Error('Pedido criado, mas não foi possível carregar o retorno.');
    }
    const order = toOrder(orderRow as Record<string, unknown>);

    let pixCopiaCola: string | null = null;
    if (input.pagamento === 'pix' && business.pix_chave) {
      pixCopiaCola = buildPixPayload({
        pixKey: business.pix_chave,
        merchantName: business.nome,
        merchantCity: 'Francisco Dumont',
        amountCentavos: order.total_centavos,
        txid: `CHICOAI${order.id.replace(/[^A-Za-z0-9]/g, '').slice(-10).toUpperCase()}`,
      });
      // Grava o código no pedido (para o comerciante conferir).
      await this.client().from('orders').update({ pix_copia_cola: pixCopiaCola }).eq('id', order.id);
      order.pix_copia_cola = pixCopiaCola;
    }
    return { order, pixCopiaCola };
  }

  async listOrdersOfBusiness(businessId: string): Promise<Order[]> {
    const { data, error } = await this.client()
      .from('orders')
      .select('*')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar pedidos: ${error.message}`);
    return (data ?? []).map((r) => toOrder(r as Record<string, unknown>));
  }

  async listMyOrders(): Promise<Order[]> {
    const { data, error } = await this.client()
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar meus pedidos: ${error.message}`);
    return (data ?? []).map((r) => toOrder(r as Record<string, unknown>));
  }

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
    const { error } = await this.client()
      .from('orders')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', orderId);
    if (error) throw new Error(`Falha ao atualizar pedido: ${error.message}`);
  }

  async getOrder(orderId: string): Promise<Order | null> {
    const { data, error } = await this.client()
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();
    if (error) throw new Error(`Falha ao carregar o pedido: ${error.message}`);
    return data ? toOrder(data as Record<string, unknown>) : null;
  }

  async listOrderStatusHistory(orderId: string): Promise<OrderStatusHistory[]> {
    const { data, error } = await this.client()
      .from('order_status_history')
      .select('*')
      .eq('order_id', orderId)
      .order('criado_em', { ascending: true });
    if (error) throw new Error(`Falha ao carregar o histórico do pedido: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as number,
      order_id: r.order_id as string,
      status_anterior: (r.status_anterior as string | null) ?? null,
      status_novo: r.status_novo as string,
      detalhe: (r.detalhe as string | null) ?? null,
      ator: (r.ator as string | null) ?? null,
      criado_em: r.criado_em as string,
    }));
  }

  async confirmReceipt(orderId: string): Promise<void> {
    const { error } = await this.client().rpc('confirm_receipt', { p_order_id: orderId });
    if (error) throw new Error(`Falha ao confirmar o recebimento: ${error.message}`);
  }

  async complaintOptions(categoria: ComplaintCategory): Promise<ComplaintResolutionOption[]> {
    const { data, error } = await this.client().rpc('complaint_options', { p_categoria: categoria });
    if (error) throw new Error(`Falha ao listar as opções de resolução: ${error.message}`);
    return (data ?? []) as ComplaintResolutionOption[];
  }

  // ============ Chat do pedido (cliente ↔ comerciante) ============
  // Decisão do Manoel (~14:51): chat dentro do app AGORA, lado a lado com o
  // WhatsApp. Só texto (v1), vinculado ao pedido, tempo real via Realtime.
  // O RLS + o trigger validate_order_message garantem que só as partes do
  // pedido veem/enviam. O WhatsApp (waLinkPedido, em lib/contacts.ts) é a
  // alternativa imediata — dois canais reduzem o risco.

  async listOrderMessages(orderId: string): Promise<OrderMessage[]> {
    const { data, error } = await this.client()
      .from('order_messages')
      .select('*')
      .eq('order_id', orderId)
      .order('criado_em', { ascending: true });
    if (error) throw new Error(`Falha ao listar mensagens: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as number,
      order_id: r.order_id as string,
      sender_id: r.sender_id as string,
      receiver_id: r.receiver_id as string,
      conteudo: r.conteudo as string,
      lido: r.lido as boolean,
      criado_em: r.criado_em as string,
    }));
  }

  async sendOrderMessage(orderId: string, receiverId: string, conteudo: string): Promise<OrderMessage> {
    const { data: session } = await this.client().auth.getSession();
    const senderId = session.session?.user?.id;
    if (!senderId) throw new Error('Entre com sua conta para enviar mensagem.');
    const texto = conteudo.trim();
    if (texto.length < 1 || texto.length > 2000) throw new Error('A mensagem precisa ter de 1 a 2000 caracteres.');
    const { data, error } = await this.client()
      .from('order_messages')
      .insert({ order_id: orderId, sender_id: senderId, receiver_id: receiverId, conteudo: texto })
      .select()
      .single();
    if (error || !data) throw new Error(`Falha ao enviar mensagem: ${error?.message ?? 'sem retorno'}`);
    return {
      id: data.id as number,
      order_id: data.order_id as string,
      sender_id: data.sender_id as string,
      receiver_id: data.receiver_id as string,
      conteudo: data.conteudo as string,
      lido: data.lido as boolean,
      criado_em: data.criado_em as string,
    };
  }

  async markMessagesAsRead(orderId: string): Promise<void> {
    const { data: session } = await this.client().auth.getSession();
    const userId = session.session?.user?.id;
    if (!userId) return;
    const { error } = await this.client()
      .from('order_messages')
      .update({ lido: true })
      .eq('order_id', orderId)
      .eq('receiver_id', userId)
      .eq('lido', false);
    if (error) throw new Error(`Falha ao marcar mensagens como lidas: ${error.message}`);
  }

  /** Outra parte do chat (017 — chat_partner_id). O cliente não vê o
   *  owner_id do comércio no tipo Business, então o servidor devolve o id
   *  da outra parte — só para quem é parte do pedido. */
  async getChatPartnerId(orderId: string): Promise<string | null> {
    const { data, error } = await this.client().rpc('chat_partner_id', { p_order_id: orderId });
    if (error) throw new Error(`Falha ao identificar o outro lado da conversa: ${error.message}`);
    return (data as string | null) ?? null;
  }

  /** Foto da reclamação no bucket 'fotos' (público; escrita só autenticado
   *  — política fotos_insert_auth, 001). O caminho carrega o pedido e um
   *  id aleatório para não colidir nem vazar nome de arquivo do aparelho. */
  async uploadComplaintPhoto(file: File, orderId: string): Promise<string> {
    if (!file.type.startsWith('image/')) throw new Error('A foto precisa ser uma imagem (JPG, PNG ou similar).');
    if (file.size > 5 * 1024 * 1024) throw new Error('A foto precisa ter no máximo 5 MB.');
    const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `reclamacoes/${orderId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await this.client().storage.from('fotos').upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (error) throw new Error(`Falha ao enviar a foto: ${error.message}`);
    const { data } = this.client().storage.from('fotos').getPublicUrl(path);
    return data.publicUrl;
  }

  // ============ Reclamações (o comerciante decide; o padrão é a exceção) ============
  // Decisões do Manoel (~14:53–14:57): o cliente abre a reclamação; o
  // COMERCIANTE decide na maioria dos casos (escolhe entre as opções
  // pré-definidas da categoria); se ele não responder em 2h, o app aplica a
  // opção padrão (a mais favorável ao cliente). O Manoel NUNCA media. A
  // resolução é cupom/crédito/reenvio/cancelamento sem cobrança — NUNCA
  // reembolso em dinheiro sem consentimento. Com consentimento dos dois, a
  // devolução do valor do item é OBRIGATÓRIA (o cliente confirma).

  async openComplaint(orderId: string, categoria: ComplaintCategory, descricao: string, fotoUrl?: string | null, itemId?: string | null): Promise<string> {
    const { data, error } = await this.client().rpc('open_complaint', {
      p_order_id: orderId,
      p_categoria: categoria,
      p_descricao: descricao,
      p_foto_url: fotoUrl ?? null,
      p_item_id: itemId ?? null,
    });
    if (error) throw new Error(`Falha ao abrir reclamação: ${error.message}`);
    return data as string;
  }

  async resolveComplaint(complaintId: string, opcao: ComplaintResolutionOption, mensagem?: string | null, valorCentavos?: number | null): Promise<void> {
    const { error } = await this.client().rpc('resolve_complaint', {
      p_complaint_id: complaintId,
      p_opcao: opcao,
      p_mensagem: mensagem ?? null,
      p_valor_centavos: valorCentavos ?? null,
    });
    if (error) throw new Error(`Falha ao resolver reclamação: ${error.message}`);
  }

  async confirmComplaintRefund(complaintId: string): Promise<void> {
    const { error } = await this.client().rpc('confirm_complaint_refund', { p_complaint_id: complaintId });
    if (error) throw new Error(`Falha ao confirmar a devolução: ${error.message}`);
  }

  async rejectComplaintRefund(complaintId: string): Promise<void> {
    const { error } = await this.client().rpc('reject_complaint_refund', { p_complaint_id: complaintId });
    if (error) throw new Error(`Falha ao rejeitar a devolução: ${error.message}`);
  }

  async reopenComplaint(complaintId: string, comentario?: string | null): Promise<void> {
    const { error } = await this.client().rpc('reopen_complaint', {
      p_complaint_id: complaintId,
      p_comentario: comentario ?? null,
    });
    if (error) throw new Error(`Falha ao reabrir reclamação: ${error.message}`);
  }

  async confirmRefundSent(complaintId: string, comprovante?: string | null): Promise<void> {
    const { error } = await this.client().rpc('confirm_refund_sent', {
      p_complaint_id: complaintId,
      p_comprovante: comprovante ?? null,
    });
    if (error) throw new Error(`Falha ao confirmar a devolução: ${error.message}`);
  }

  async listMyComplaints(): Promise<Complaint[]> {
    const { data, error } = await this.client()
      .from('complaints')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar reclamações: ${error.message}`);
    return (data ?? []).map((r) => toComplaint(r as Record<string, unknown>));
  }

  async listComplaintsOfBusiness(businessId: string): Promise<Complaint[]> {
    const { data, error } = await this.client()
      .from('complaints')
      .select('*')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar reclamações: ${error.message}`);
    return (data ?? []).map((r) => toComplaint(r as Record<string, unknown>));
  }

  async listComplaintEvents(complaintId: string): Promise<ComplaintEvent[]> {
    const { data, error } = await this.client()
      .from('complaint_events')
      .select('*')
      .eq('complaint_id', complaintId)
      .order('criado_em', { ascending: true });
    if (error) throw new Error(`Falha ao listar o histórico da reclamação: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as number,
      complaint_id: r.complaint_id as string,
      evento: r.evento as string,
      ator: (r.ator as string | null) ?? null,
      detalhe: (r.detalhe as string | null) ?? null,
      criado_em: r.criado_em as string,
    }));
  }

  // ============ Cupons (desconto — nunca retira dinheiro de ninguém) ============

  async listMyCoupons(): Promise<Coupon[]> {
    const { data, error } = await this.client()
      .from('coupons')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar cupons: ${error.message}`);
    return (data ?? []).map((r) => toCoupon(r as Record<string, unknown>));
  }

  async listCouponsOfBusiness(businessId: string): Promise<Coupon[]> {
    const { data, error } = await this.client()
      .from('coupons')
      .select('*')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar cupons: ${error.message}`);
    return (data ?? []).map((r) => toCoupon(r as Record<string, unknown>));
  }

  // ============ Promoções ============

  async listPromotionsOfBusiness(businessId: string): Promise<Promotion[]> {
    const { data, error } = await this.client()
      .from('promotions')
      .select('*')
      .eq('business_id', businessId)
      .order('data_inicio', { ascending: false });
    if (error) throw new Error(`Falha ao listar promoções: ${error.message}`);
    return (data ?? []).map((r) => toPromotion(r as Record<string, unknown>));
  }

  async listActivePromotionsOfProduct(productId: string): Promise<Promotion[]> {
    const now = new Date().toISOString();
    const { data, error } = await this.client()
      .from('promotions')
      .select('*')
      .eq('product_id', productId)
      .eq('ativo', true)
      .lte('data_inicio', now)
      .gt('data_fim', now)
      .order('data_inicio', { ascending: false });
    if (error) throw new Error(`Falha ao listar promoções: ${error.message}`);
    return (data ?? []).map((r) => toPromotion(r as Record<string, unknown>));
  }

  async addPromotion(businessId: string, input: {
    productId: string;
    tipo: 'percentual' | 'preco_fixo';
    descontoPercentual?: number | null;
    precoPromocionalCentavos?: number | null;
    dataInicio: string;
    dataFim: string;
    limite?: number | null;
  }): Promise<Promotion> {
    const id = `PRM-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const { data, error } = await this.client()
      .from('promotions')
      .insert({
        id,
        product_id: input.productId,
        business_id: businessId,
        tipo: input.tipo,
        desconto_percentual: input.descontoPercentual ?? null,
        preco_promocional_centavos: input.precoPromocionalCentavos ?? null,
        data_inicio: input.dataInicio,
        data_fim: input.dataFim,
        limite: input.limite ?? null,
        ativo: true,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Falha ao criar promoção: ${error?.message ?? 'sem retorno'}`);
    return toPromotion(data as Record<string, unknown>);
  }

  async setPromotionActive(promotionId: string, ativo: boolean): Promise<void> {
    const { error } = await this.client()
      .from('promotions')
      .update({ ativo, updated_at: new Date().toISOString() })
      .eq('id', promotionId);
    if (error) throw new Error(`Falha ao ${ativo ? 'ativar' : 'desativar'} promoção: ${error.message}`);
  }

  async deletePromotion(promotionId: string): Promise<void> {
    const { error } = await this.client().from('promotions').delete().eq('id', promotionId);
    if (error) throw new Error(`Falha ao excluir promoção: ${error.message}`);
  }

  async getPrecoVigente(productId: string): Promise<PrecoVigente> {
    const { data, error } = await this.client().rpc('preco_vigente', { p_product_id: productId });
    if (error) throw new Error(`Falha ao consultar o preço vigente: ${error.message}`);
    const row = (data as { preco_centavos: number; preco_original_centavos: number; promocao_id: string | null }[] | null)?.[0];
    if (!row) throw new Error('Produto não encontrado.');
    return {
      preco_centavos: row.preco_centavos,
      preco_original_centavos: row.preco_original_centavos,
      promocao_id: row.promocao_id,
    };
  }

  async listActivePromotionsOfBusiness(businessId: string): Promise<{ promotion: Promotion; productName: string }[]> {
    const now = new Date().toISOString();
    const { data, error } = await this.client()
      .from('promotions')
      .select('*, products(nome)')
      .eq('business_id', businessId)
      .eq('ativo', true)
      .lte('data_inicio', now)
      .gt('data_fim', now)
      .order('data_inicio', { ascending: false });
    if (error) throw new Error(`Falha ao listar promoções: ${error.message}`);
    const out: { promotion: Promotion; productName: string }[] = [];
    for (const row of data ?? []) {
      const prod = (row as Record<string, unknown>).products as { nome?: string } | null;
      out.push({ promotion: toPromotion(row as Record<string, unknown>), productName: prod?.nome ?? 'Produto' });
    }
    return out;
  }

  /** Todas as promoções ativas da cidade (para a página de ofertas). O
   *  limite de usos é conferido no cliente: o Supabase não expressa
   *  "usados < limite OU limite nulo" numa única condição simples aqui —
   *  o filtro final é feito em JS (a lista é pequena, um comércio por vez). */
  async listActivePromotions(): Promise<{ promotion: Promotion; productName: string; business: Business }[]> {
    const now = new Date().toISOString();
    const { data, error } = await this.client()
      .from('promotions')
      .select('*, products(nome), businesses(*)')
      .eq('ativo', true)
      .lte('data_inicio', now)
      .gt('data_fim', now)
      .order('data_inicio', { ascending: false })
      .limit(100);
    if (error) throw new Error(`Falha ao listar promoções: ${error.message}`);
    const out: { promotion: Promotion; productName: string; business: Business }[] = [];
    for (const row of data ?? []) {
      const promo = toPromotion(row as Record<string, unknown>);
      if (promo.limite !== null && promo.usados >= promo.limite) continue;
      const prod = (row as Record<string, unknown>).products as { nome?: string } | null;
      const biz = (row as Record<string, unknown>).businesses as Record<string, unknown> | null;
      if (!biz || biz.status !== 'ativo') continue;
      out.push({ promotion: promo, productName: prod?.nome ?? 'Produto', business: toBusiness(biz) });
    }
    return out;
  }

  // ============ Ajuda e suporte ============
  // Artigos da central de ajuda (help_articles) + abertura de ticket
  // (support_tickets). O atendimento é HUMANO em v1 — o campo atendido_por
  // já existe para o time de agentes de IA (futuro, nada construído).

  async listHelpArticles(): Promise<HelpArticle[]> {
    const { data, error } = await this.client()
      .from('help_articles')
      .select('*')
      .eq('ativo', true)
      .order('ordem', { ascending: true });
    if (error) throw new Error(`Falha ao carregar a ajuda: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      slug: r.slug as string,
      titulo: r.titulo as string,
      conteudo: r.conteudo as string,
      categoria: r.categoria as string,
      ordem: r.ordem as number,
    }));
  }

  async createSupportTicket(
    assunto: string,
    mensagem: string,
    canal: 'app' | 'whatsapp' | 'email',
    businessId?: string | null,
  ): Promise<SupportTicket> {
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) throw new Error('Entre com sua conta para pedir suporte.');
    const a = assunto.trim();
    const m = mensagem.trim();
    if (a.length < 2 || a.length > 120) throw new Error('O assunto precisa ter de 2 a 120 caracteres.');
    if (m.length < 2) throw new Error('Descreva o que aconteceu (mín. 2 caracteres).');
    const id = `TK-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { data, error } = await this.client()
      .from('support_tickets')
      .insert({
        id,
        user_id: session.session.user.id,
        business_id: businessId ?? null,
        assunto: a,
        mensagem: m,
        canal,
        status: 'aberto',
        atendido_por: 'humano',
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Falha ao abrir o ticket: ${error?.message ?? 'sem retorno'}`);
    return {
      id: data.id as string,
      user_id: data.user_id as string,
      business_id: (data.business_id as string | null) ?? null,
      assunto: data.assunto as string,
      mensagem: data.mensagem as string,
      canal: data.canal as SupportTicket['canal'],
      status: data.status as SupportTicket['status'],
      atendido_por: data.atendido_por as SupportTicket['atendido_por'],
      resposta: (data.resposta as string | null) ?? null,
      criado_em: data.created_at as string,
    };
  }

  async listMySupportTickets(): Promise<SupportTicket[]> {
    const { data, error } = await this.client()
      .from('support_tickets')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar seus tickets: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      user_id: r.user_id as string,
      business_id: (r.business_id as string | null) ?? null,
      assunto: r.assunto as string,
      mensagem: r.mensagem as string,
      canal: r.canal as SupportTicket['canal'],
      status: r.status as SupportTicket['status'],
      atendido_por: r.atendido_por as SupportTicket['atendido_por'],
      resposta: (r.resposta as string | null) ?? null,
      criado_em: r.created_at as string,
    }));
  }

  // ============ Push (Web Push — assinatura do aparelho) ============

  async savePushSubscription(subscription: {
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent?: string | null;
  }): Promise<void> {
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) throw new Error('Entre com sua conta para ativar as notificações.');
    const { error } = await this.client()
      .from('push_subscriptions')
      .upsert(
        {
          user_id: session.session.user.id,
          endpoint: subscription.endpoint,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
          user_agent: subscription.userAgent ?? null,
          atualizado_em: new Date().toISOString(),
        },
        { onConflict: 'endpoint' },
      );
    if (error) throw new Error(`Falha ao salvar a assinatura de push: ${error.message}`);
  }

  async listMyPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
    const { data, error } = await this.client()
      .from('push_subscriptions')
      .select('id, endpoint, user_agent, criado_em')
      .order('criado_em', { ascending: false });
    if (error) throw new Error(`Falha ao listar as assinaturas de push: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      endpoint: r.endpoint as string,
      user_agent: (r.user_agent as string | null) ?? null,
      criado_em: r.criado_em as string,
    }));
  }

  async removePushSubscription(endpoint: string): Promise<void> {
    const { error } = await this.client()
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', endpoint);
    if (error) throw new Error(`Falha ao desligar o push: ${error.message}`);
  }

  // ============ Motoboys / entregas (modelo híbrido) ============
  // Decisão do Manoel (~14:21): entregador PRÓPRIO do comerciante OU
  // motoboy do POOL — os dois valem. Cadastro nasce 'pendente' e só o
  // admin aprova (o trigger trava auto-aprovação). O comerciante escolhe
  // por pedido; o pool é aceito pelo motoboy (claim_delivery, atômico).
  // A visibilidade das entregas do pool para o motoboy aprovado e a
  // notificação 'entrega_disponivel' são da migration 009.

  async submitCourierRegistration(input: CourierInput): Promise<Courier> {
    const parsed = courierSchema.parse(input);
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) {
      throw new Error('Crie sua conta (ou entre) antes de se cadastrar como entregador — o cadastro fica vinculado a ela.');
    }
    const userId = session.session.user.id;
    // Vínculo próprio: só um comércio DO PRÓPRIO usuário (o RLS até
    // permitiria outro id, mas o app nunca oferece — defesa em profundidade).
    let businessId: string | null = null;
    if (parsed.business_id) {
      const mine = await this.listMyBusinesses();
      if (!mine.some((b) => b.id === parsed.business_id)) {
        throw new Error('Você só pode se vincular a um comércio seu. Para o pool, deixe o vínculo em branco.');
      }
      businessId = parsed.business_id;
    }
    const id = `CUR-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { data, error } = await this.client()
      .from('couriers')
      .insert({
        id,
        user_id: userId,
        nome: parsed.nome,
        telefone: parsed.telefone ? formatPhoneE164(parsed.telefone) : null,
        veiculo: parsed.veiculo,
        placa: parsed.placa || null,
        cnh: parsed.cnh || null,
        pix_chave: parsed.pix_chave || null,
        business_id: businessId,
        status: 'pendente',
        disponivel: false,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Falha ao enviar o cadastro: ${error?.message ?? 'sem retorno'}`);
    return toCourier(data as Record<string, unknown>);
  }

  async listMyCourier(): Promise<Courier | null> {
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) return null;
    const { data, error } = await this.client()
      .from('couriers')
      .select('*')
      .eq('user_id', session.session.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Falha ao carregar seu cadastro de entregador: ${error.message}`);
    return data ? toCourier(data as Record<string, unknown>) : null;
  }

  async listCouriersOfBusiness(businessId: string): Promise<Courier[]> {
    const { data, error } = await this.client()
      .from('couriers')
      .select('*')
      .eq('business_id', businessId)
      .order('nome', { ascending: true });
    if (error) throw new Error(`Falha ao listar entregadores: ${error.message}`);
    return (data ?? []).map((r) => toCourier(r as Record<string, unknown>));
  }

  async listPendingCouriers(): Promise<Courier[]> {
    const { data, error } = await this.client()
      .from('couriers')
      .select('*')
      .eq('status', 'pendente')
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Falha ao listar motoboys pendentes: ${error.message}`);
    return (data ?? []).map((r) => toCourier(r as Record<string, unknown>));
  }

  async listAllCouriers(): Promise<Courier[]> {
    const { data, error } = await this.client()
      .from('couriers')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar motoboys: ${error.message}`);
    return (data ?? []).map((r) => toCourier(r as Record<string, unknown>));
  }

  async approveCourier(id: string): Promise<void> {
    const { error } = await this.client()
      .from('couriers')
      .update({ status: 'aprovado', updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao aprovar motoboy: ${error.message}`);
  }

  async rejectCourier(id: string): Promise<void> {
    const { error } = await this.client()
      .from('couriers')
      .update({ status: 'rejeitado', updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao rejeitar motoboy: ${error.message}`);
  }

  async setCourierAvailable(id: string, disponivel: boolean): Promise<void> {
    const { error } = await this.client()
      .from('couriers')
      .update({ disponivel, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao mudar disponibilidade: ${error.message}`);
  }

  async linkCourierToBusiness(id: string, businessId: string | null): Promise<void> {
    const { error } = await this.client()
      .from('couriers')
      .update({ business_id: businessId, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao vincular motoboy: ${error.message}`);
  }

  async listPoolDeliveriesAvailable(): Promise<Delivery[]> {
    const { data, error } = await this.client()
      .from('deliveries')
      .select('*')
      .eq('tipo', 'pool')
      .eq('status', 'aguardando_entregador')
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Falha ao listar entregas do pool: ${error.message}`);
    return (data ?? []).map((r) => toDelivery(r as Record<string, unknown>));
  }

  async listMyDeliveries(): Promise<Delivery[]> {
    const courier = await this.listMyCourier();
    if (!courier) return [];
    const { data, error } = await this.client()
      .from('deliveries')
      .select('*')
      .eq('courier_id', courier.id)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar minhas entregas: ${error.message}`);
    return (data ?? []).map((r) => toDelivery(r as Record<string, unknown>));
  }

  async listDeliveriesOfBusiness(businessId: string): Promise<Delivery[]> {
    const { data, error } = await this.client()
      .from('deliveries')
      .select('*')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar entregas: ${error.message}`);
    return (data ?? []).map((r) => toDelivery(r as Record<string, unknown>));
  }

  async getDeliveryOfOrder(orderId: string): Promise<Delivery | null> {
    const { data, error } = await this.client()
      .from('deliveries')
      .select('*')
      .eq('order_id', orderId)
      .maybeSingle();
    if (error) throw new Error(`Falha ao carregar a entrega: ${error.message}`);
    return data ? toDelivery(data as Record<string, unknown>) : null;
  }

  async createDelivery(orderId: string, businessId: string, tipo: DeliveryType, courierId?: string | null): Promise<Delivery> {
    if (tipo === 'proprio' && !courierId) {
      throw new Error('Escolha o entregador próprio para esta entrega.');
    }
    const id = `DLV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { data, error } = await this.client()
      .from('deliveries')
      .insert({
        id,
        order_id: orderId,
        business_id: businessId,
        tipo,
        courier_id: tipo === 'proprio' ? courierId : null,
        status: 'aguardando_entregador',
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Falha ao criar a entrega: ${error?.message ?? 'sem retorno'}`);
    return toDelivery(data as Record<string, unknown>);
  }

  async claimDelivery(deliveryId: string): Promise<void> {
    const { error } = await this.client().rpc('claim_delivery', { p_delivery_id: deliveryId });
    if (error) throw new Error(`Falha ao aceitar a entrega: ${error.message}`);
  }

  async updateDeliveryStatus(deliveryId: string, status: DeliveryStatus): Promise<void> {
    const { error } = await this.client()
      .from('deliveries')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', deliveryId);
    if (error) throw new Error(`Falha ao atualizar a entrega: ${error.message}`);
  }

  async cancelDelivery(deliveryId: string): Promise<void> {
    await this.updateDeliveryStatus(deliveryId, 'cancelado');
  }

  async sendCourierLocation(
    deliveryId: string,
    courierId: string,
    latitude: number,
    longitude: number,
    precisaoM?: number | null,
  ): Promise<void> {
    // Uma linha por entrega (upsert por delivery_id): é a posição ATUAL,
    // não um histórico — o trigger apaga a linha quando a entrega termina.
    const { error } = await this.client()
      .from('courier_locations')
      .upsert(
        { delivery_id: deliveryId, courier_id: courierId, latitude, longitude, precisao_m: precisaoM ?? null },
        { onConflict: 'delivery_id' },
      );
    if (error) throw new Error(`Falha ao enviar a posição: ${error.message}`);
  }

  async getCourierLocation(deliveryId: string): Promise<CourierLocation | null> {
    const { data, error } = await this.client()
      .from('courier_locations')
      .select('*')
      .eq('delivery_id', deliveryId)
      .maybeSingle();
    if (error) throw new Error(`Falha ao carregar a posição: ${error.message}`);
    if (!data) return null;
    return {
      delivery_id: data.delivery_id as string,
      courier_id: data.courier_id as string,
      latitude: data.latitude as number,
      longitude: data.longitude as number,
      precisao_m: (data.precisao_m as number | null) ?? null,
      atualizado_em: data.atualizado_em as string,
    };
  }

  async confirmPickup(deliveryId: string, codigo: string): Promise<void> {
    const { error } = await this.client().rpc('confirm_pickup', {
      p_delivery_id: deliveryId,
      p_codigo: codigo.trim(),
    });
    if (error) throw new Error(`Falha ao confirmar a retirada: ${error.message}`);
  }

  async confirmDelivery(deliveryId: string, codigo: string): Promise<void> {
    const { error } = await this.client().rpc('confirm_delivery', {
      p_delivery_id: deliveryId,
      p_codigo: codigo.trim(),
    });
    if (error) throw new Error(`Falha ao confirmar a entrega: ${error.message}`);
  }

  async listFavorites(): Promise<Business[]> {
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) return [];
    const { data, error } = await this.client()
      .from('favorites')
      .select('business_id, businesses(*)');
    if (error) throw new Error(`Falha ao listar favoritos: ${error.message}`);
    const out: Business[] = [];
    for (const row of data ?? []) {
      const biz = (row as Record<string, unknown>).businesses as Record<string, unknown> | null;
      if (biz && biz.status === 'ativo') out.push(toBusiness(biz));
    }
    return out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  async isFavorite(businessId: string): Promise<boolean> {
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) return false;
    const { data, error } = await this.client()
      .from('favorites')
      .select('business_id')
      .eq('user_id', session.session.user.id)
      .eq('business_id', businessId)
      .maybeSingle();
    if (error) return false;
    return Boolean(data);
  }

  async toggleFavorite(businessId: string): Promise<boolean> {
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) {
      throw new Error('Entre com sua conta para salvar favoritos em mais de um aparelho.');
    }
    const userId = session.session.user.id;
    const fav = await this.isFavorite(businessId);
    if (fav) {
      const { error } = await this.client()
        .from('favorites')
        .delete()
        .eq('user_id', userId)
        .eq('business_id', businessId);
      if (error) throw new Error(`Falha ao remover favorito: ${error.message}`);
      return false;
    }
    const { error } = await this.client()
      .from('favorites')
      .insert({ user_id: userId, business_id: businessId });
    if (error) throw new Error(`Falha ao salvar favorito: ${error.message}`);
    return true;
  }

  async submitMerchantRegistration(input: MerchantRegistrationInput): Promise<MerchantRegistration> {
    const parsed = merchantRegistrationSchema.parse(input);
    const { data: session } = await this.client().auth.getSession();
    // O cadastro de comerciante EXIGE conta (iFood): o comércio fica
    // vinculado ao usuário que cadastrou, para ele gerenciar depois.
    if (!session.session) {
      throw new Error('Crie sua conta (ou entre) antes de cadastrar o negócio — o comércio fica vinculado a ela.');
    }
    const id = `RG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const businessId = `FD-N${Date.now().toString(36)}`;
    let categoriaId = parsed.categoria_id;
    if (parsed.categoria_sugerida) {
      const slug = slugify(parsed.categoria_sugerida);
      const { data: existing } = await this.client()
        .from('categories')
        .select('id')
        .eq('id', slug)
        .maybeSingle();
      if (!existing) {
        await this.client().from('categories').insert({
          id: slug,
          nome: parsed.categoria_sugerida.trim(),
          icone: 'pin',
          ordem: 99,
        });
      }
      categoriaId = slug;
    }
    const ownerId = session.session.user.id;
    // A ORDEM importa: registrations.business_id referencia businesses(id)
    // (FK) — o comércio tem que existir ANTES do registro. Inserir o
    // registro primeiro quebra o cadastro inteiro (409, violação de FK) e
    // nenhum comércio é criado. O RLS exige owner_id = auth.uid() e
    // status='pendente' — o cadastro do comerciante nasce pendente.
    const { error: bizError } = await this.client().from('businesses').insert({
      id: businessId,
      owner_id: ownerId,
      nome: parsed.nome,
      categoria_id: categoriaId,
      descricao: parsed.descricao || null,
      endereco: parsed.endereco || null,
      bairro: parsed.bairro || null,
      cep: '39387-000',
      telefone: parsed.telefone ? formatPhoneE164(parsed.telefone) : null,
      whatsapp: parsed.whatsapp ? formatPhoneE164(parsed.whatsapp) : null,
      pix_chave: parsed.pix_chave || null,
      pix_tipo: parsed.pix_tipo || null,
      horario_original: parsed.horario_texto || null,
      foto_url: parsed.foto_url || null,
      verificado: false,
      status: 'pendente',
      plano_status: 'trial',
      fonte: 'cadastro do comerciante',
      observacao: `Cadastro via app (registro ${id}).`,
      cnpj: parsed.cnpj || null,
      aceita_entrega: parsed.aceita_entrega ?? true,
      aceita_retirada: parsed.aceita_retirada ?? true,
      taxa_entrega_centavos: parsed.taxa_entrega_centavos ?? 0,
      pedido_minimo_centavos: parsed.pedido_minimo_centavos ?? 0,
      tempo_preparo_min: parsed.tempo_preparo_min ?? null,
      mp_public_key: parsed.mp_public_key || null,
      mp_taxa_percentual: parsed.mp_taxa_percentual ?? null,
      mp_ativo: false,
    });
    if (bizError) throw new Error(`Falha ao enviar cadastro: ${bizError.message}`);
    const { data, error } = await this.client()
      .from('registrations')
      .insert({
        id,
        business_id: businessId,
        nome: parsed.nome,
        categoria_id: categoriaId,
        categoria_sugerida: parsed.categoria_sugerida || null,
        descricao: parsed.descricao || null,
        endereco: parsed.endereco || null,
        bairro: parsed.bairro || null,
        telefone: parsed.telefone ? formatPhoneE164(parsed.telefone) : null,
        whatsapp: parsed.whatsapp ? formatPhoneE164(parsed.whatsapp) : null,
        pix_chave: parsed.pix_chave || null,
        pix_tipo: parsed.pix_tipo || null,
        horario_texto: parsed.horario_texto || null,
        nome_contato: parsed.nome_contato || null,
        cnpj: parsed.cnpj || null,
        foto_url: parsed.foto_url || null,
        aceita_entrega: parsed.aceita_entrega ?? true,
        aceita_retirada: parsed.aceita_retirada ?? true,
        taxa_entrega_centavos: parsed.taxa_entrega_centavos ?? 0,
        pedido_minimo_centavos: parsed.pedido_minimo_centavos ?? 0,
        tempo_preparo_min: parsed.tempo_preparo_min ?? null,
        mp_public_key: parsed.mp_public_key || null,
        mp_taxa_percentual: parsed.mp_taxa_percentual ?? null,
        owner_id: ownerId,
        status: 'pendente',
      })
      .select()
      .single();
    if (error) {
      // O comércio já foi criado — remove para não deixar um comércio
      // órfão pendente sem registro vinculado.
      await this.client().from('businesses').delete().eq('id', businessId);
      throw new Error(`Falha ao enviar cadastro: ${error.message}`);
    }
    const row = data as Record<string, unknown>;
    return {
      id: row.id as string,
      business_id: row.business_id as string,
      nome: row.nome as string,
      categoria_id: row.categoria_id as string,
      categoria_sugerida: (row.categoria_sugerida as string | null) ?? null,
      descricao: (row.descricao as string | null) ?? null,
      endereco: (row.endereco as string | null) ?? null,
      bairro: (row.bairro as string | null) ?? null,
      telefone: (row.telefone as string | null) ?? null,
      whatsapp: (row.whatsapp as string | null) ?? null,
      pix_chave: (row.pix_chave as string | null) ?? null,
      pix_tipo: (row.pix_tipo as MerchantRegistration['pix_tipo']) ?? null,
      horario_texto: (row.horario_texto as string | null) ?? null,
      nome_contato: (row.nome_contato as string | null) ?? null,
      cnpj: (row.cnpj as string | null) ?? null,
      aceita_entrega: row.aceita_entrega !== false,
      aceita_retirada: row.aceita_retirada !== false,
      taxa_entrega_centavos: (row.taxa_entrega_centavos as number) ?? 0,
      pedido_minimo_centavos: (row.pedido_minimo_centavos as number) ?? 0,
      tempo_preparo_min: (row.tempo_preparo_min as number | null) ?? null,
      mp_public_key: (row.mp_public_key as string | null) ?? null,
      mp_taxa_percentual: (row.mp_taxa_percentual as number | null) ?? null,
      status: row.status as MerchantRegistration['status'],
      motivo_rejeicao: (row.motivo_rejeicao as string | null) ?? null,
      criado_em: row.created_at as string,
    };
  }

  async listMyBusinesses(): Promise<Business[]> {
    const { data: session } = await this.client().auth.getSession();
    if (!session.session) return [];
    const { data, error } = await this.client()
      .from('businesses')
      .select('*')
      .eq('owner_id', session.session.user.id)
      .order('nome', { ascending: true });
    if (error) throw new Error(`Falha ao listar meus negócios: ${error.message}`);
    return (data ?? []).map((r) => toBusiness(r as Record<string, unknown>));
  }

  async listPendingBusinesses(): Promise<Business[]> {
    const { data, error } = await this.client()
      .from('businesses')
      .select('*')
      .eq('status', 'pendente')
      .order('nome', { ascending: true });
    if (error) throw new Error(`Falha ao listar pendentes: ${error.message}`);
    return (data ?? []).map((r) => toBusiness(r as Record<string, unknown>));
  }

  async listPendingRegistrations(): Promise<MerchantRegistration[]> {
    const { data, error } = await this.client()
      .from('registrations')
      .select('*')
      .eq('status', 'pendente')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar cadastros: ${error.message}`);
    return (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: r.id as string,
        business_id: r.business_id as string,
        nome: r.nome as string,
        categoria_id: r.categoria_id as string,
        categoria_sugerida: (r.categoria_sugerida as string | null) ?? null,
        descricao: (r.descricao as string | null) ?? null,
        endereco: (r.endereco as string | null) ?? null,
        bairro: (r.bairro as string | null) ?? null,
        telefone: (r.telefone as string | null) ?? null,
        whatsapp: (r.whatsapp as string | null) ?? null,
        pix_chave: (r.pix_chave as string | null) ?? null,
        pix_tipo: (r.pix_tipo as MerchantRegistration['pix_tipo']) ?? null,
        horario_texto: (r.horario_texto as string | null) ?? null,
        nome_contato: (r.nome_contato as string | null) ?? null,
        cnpj: (r.cnpj as string | null) ?? null,
        aceita_entrega: r.aceita_entrega !== false,
        aceita_retirada: r.aceita_retirada !== false,
        taxa_entrega_centavos: (r.taxa_entrega_centavos as number) ?? 0,
        pedido_minimo_centavos: (r.pedido_minimo_centavos as number) ?? 0,
        tempo_preparo_min: (r.tempo_preparo_min as number | null) ?? null,
        mp_public_key: (r.mp_public_key as string | null) ?? null,
        mp_taxa_percentual: (r.mp_taxa_percentual as number | null) ?? null,
        status: r.status as MerchantRegistration['status'],
        motivo_rejeicao: (r.motivo_rejeicao as string | null) ?? null,
        criado_em: r.created_at as string,
      };
    });
  }

  async approveBusiness(id: string): Promise<void> {
    const { error } = await this.client()
      .from('businesses')
      .update({ status: 'ativo', verificado: true, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao aprovar: ${error.message}`);
  }

  async rejectBusiness(id: string, motivo: string): Promise<void> {
    const { error } = await this.client()
      .from('businesses')
      .update({ status: 'inativo', updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao rejeitar: ${error.message}`);
    await this.client()
      .from('registrations')
      .update({ status: 'rejeitado', motivo_rejeicao: motivo })
      .eq('business_id', id);
  }

  async updateBusiness(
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
  ): Promise<void> {
    const { error } = await this.client()
      .from('businesses')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao atualizar comércio: ${error.message}`);
  }

  async addCategory(nome: string, icone = 'pin'): Promise<CategoryRecord> {
    const id = slugify(nome);
    const { data, error } = await this.client()
      .from('categories')
      .upsert({ id, nome: nome.trim(), icone, ordem: 99 }, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw new Error(`Falha ao criar categoria: ${error.message}`);
    return toCategory(data as Record<string, unknown>);
  }

  async listEvents(): Promise<BusinessEvent[]> {
    const { data, error } = await this.client()
      .from('events')
      .select('*')
      .order('data', { ascending: true, nullsFirst: false });
    if (error) throw new Error(`Falha ao listar eventos: ${error.message}`);
    return (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: r.id as string,
        titulo: r.titulo as string,
        data_texto: r.data_texto as string,
        data: (r.data as string | null) ?? null,
        descricao: (r.descricao as string | null) ?? null,
        local: (r.local as string | null) ?? null,
        business_id: (r.business_id as string | null) ?? null,
      };
    });
  }

  async getStats(): Promise<{
    totalAtivos: number;
    totalPendentes: number;
    totalOfertasAtivas: number;
    totalFavoritos: number;
    totalCliquesWhatsapp: number;
    totalVisualizacoes: number;
    totalPedidos: number;
    totalComissoesCentavos: number;
    porCategoria: { categoria_id: string; total: number }[];
  }> {
    const client = this.client();
    const [ativosRes, pendentesRes, ofertasRes, pedidosRes, favRes] = await Promise.all([
      client.from('businesses').select('id, categoria_id, visualizacoes, cliques_whatsapp', { count: 'exact' }).eq('status', 'ativo'),
      client.from('businesses').select('id', { count: 'exact', head: true }).eq('status', 'pendente'),
      client.from('offers').select('id', { count: 'exact', head: true }).gte('valida_ate', new Date().toISOString().slice(0, 10)),
      client.from('orders').select('comissao_centavos'),
      client.from('favorites').select('business_id', { count: 'exact', head: true }),
    ]);
    const ativos = (ativosRes.data ?? []) as { categoria_id: string; visualizacoes: number; cliques_whatsapp: number }[];
    const pedidos = (pedidosRes.data ?? []) as { comissao_centavos: number }[];
    const porCategoriaMap = new Map<string, number>();
    for (const b of ativos) porCategoriaMap.set(b.categoria_id, (porCategoriaMap.get(b.categoria_id) ?? 0) + 1);
    return {
      totalAtivos: ativosRes.count ?? ativos.length,
      totalPendentes: pendentesRes.count ?? 0,
      totalOfertasAtivas: ofertasRes.count ?? 0,
      totalFavoritos: favRes.count ?? 0,
      totalCliquesWhatsapp: ativos.reduce((s, b) => s + (b.cliques_whatsapp ?? 0), 0),
      totalVisualizacoes: ativos.reduce((s, b) => s + (b.visualizacoes ?? 0), 0),
      totalPedidos: pedidos.length,
      totalComissoesCentavos: pedidos.reduce((s, o) => s + (o.comissao_centavos ?? 0), 0),
      porCategoria: [...porCategoriaMap.entries()].map(([categoria_id, total]) => ({ categoria_id, total })),
    };
  }
}

export const supabaseRepo = new SupabaseRepository();

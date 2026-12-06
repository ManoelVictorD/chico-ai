// Repositório LOCAL (Dexie/IndexedDB) — funciona offline, sem conta, sem
// servidor. É o modo inicial do app e o fallback quando o Supabase não está
// configurado. Mesmo aqui o total do pedido é calculado a partir dos preços
// do banco (nunca aceito do cliente) — a regra vale nos dois modos.

import { db, seedIfEmpty } from '../db/db';
import { comissaoDoPedido } from '../lib/config';
import { isOpenNow } from '../lib/hours';
import { buildPixPayload } from '../lib/pix';
import { searchBusinesses } from '../lib/search';
import {
  CATEGORIES,
  type Business,
  type BusinessEvent,
  type CategoryRecord,
  type MerchantRegistration,
  type Offer,
  type Order,
  type Product,
} from '../lib/types';
import { cartTotal } from '../lib/money';
import {
  formatPhoneE164,
  merchantRegistrationSchema,
  offerSchema,
  productSchema,
  type MerchantRegistrationInput,
  type OfferInput,
  type ProductInput as ProductValidationInput,
} from './validation';
import type {
  DirectoryRepository,
  PlaceOrderInput,
  PlaceOrderResult,
  ProductInput,
} from './repository';

const nowIso = () => new Date().toISOString();
const todayIso = () => new Date().toISOString().slice(0, 10);
/** Ids dos negócios cadastrados neste aparelho (modo local, sem conta). */
const MY_BUSINESSES_KEY = 'chico-ai:minhas-empresas';
const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function byName(a: Business, b: Business): number {
  return a.nome.localeCompare(b.nome, 'pt-BR');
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

export class LocalRepository implements DirectoryRepository {
  readonly mode = 'local' as const;

  async ensureSeeded(): Promise<void> {
    await seedIfEmpty();
  }

  async listActiveBusinesses(): Promise<Business[]> {
    const all = await db.businesses.where('status').equals('ativo').toArray();
    return all.sort(byName);
  }

  async listBusinessesByCategory(categoryId: string): Promise<Business[]> {
    const all = await db.businesses
      .where('categoria_id')
      .equals(categoryId)
      .and((b) => b.status === 'ativo')
      .toArray();
    return all.sort(byName);
  }

  async searchDirectory(query: string): Promise<Business[]> {
    const active = await this.listActiveBusinesses();
    return searchBusinesses(active, CATEGORIES, query);
  }

  async listOpenNow(now: Date = new Date()): Promise<Business[]> {
    const active = await this.listActiveBusinesses();
    return active.filter((b) => isOpenNow(b.horario, now));
  }

  async getBusiness(id: string): Promise<Business | undefined> {
    return db.businesses.get(id);
  }

  async recordView(id: string): Promise<void> {
    await db.businesses.where('id').equals(id).modify((b) => {
      b.visualizacoes += 1;
    });
  }

  async recordWhatsappClick(id: string): Promise<void> {
    await db.businesses.where('id').equals(id).modify((b) => {
      b.cliques_whatsapp += 1;
    });
  }

  async listCategories(): Promise<CategoryRecord[]> {
    const cats = await db.categories.toArray();
    return cats.sort((a, b) => a.ordem - b.ordem);
  }

  async listActiveOffers(): Promise<{ offer: Offer; business: Business }[]> {
    const today = todayIso();
    const offers = await db.offers.where('valida_ate').aboveOrEqual(today).toArray();
    const out: { offer: Offer; business: Business }[] = [];
    for (const offer of offers) {
      const business = await db.businesses.get(offer.business_id);
      if (business && business.status === 'ativo') out.push({ offer, business });
    }
    return out.sort((a, b) => a.offer.valida_ate.localeCompare(b.offer.valida_ate));
  }

  async listOffersOfBusiness(businessId: string): Promise<Offer[]> {
    const today = todayIso();
    return db.offers
      .where('business_id')
      .equals(businessId)
      .and((o) => o.valida_ate >= today)
      .toArray();
  }

  async addOffer(businessId: string, input: OfferInput): Promise<Offer> {
    const parsed = offerSchema.parse(input);
    const business = await db.businesses.get(businessId);
    if (!business) throw new Error('Comércio não encontrado.');
    const offer: Offer = {
      id: newId('OF'),
      business_id: businessId,
      titulo: parsed.titulo,
      descricao: parsed.descricao || null,
      foto_url: null,
      valida_ate: parsed.valida_ate,
      criado_em: nowIso(),
    };
    await db.offers.put(offer);
    return offer;
  }

  async listProductsOfBusiness(businessId: string, onlyAvailable = true): Promise<Product[]> {
    const all = await db.products.where('business_id').equals(businessId).toArray();
    const list = onlyAvailable ? all.filter((p) => p.disponivel) : all;
    return list.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  async addProduct(businessId: string, input: ProductInput): Promise<Product> {
    const parsed = productSchema.parse({
      nome: input.nome,
      descricao: input.descricao ?? '',
      preco_centavos: input.precoCentavos,
    } as ProductValidationInput);
    const business = await db.businesses.get(businessId);
    if (!business) throw new Error('Comércio não encontrado.');
    const product: Product = {
      id: newId('PR'),
      business_id: businessId,
      nome: parsed.nome,
      descricao: parsed.descricao || null,
      preco_centavos: parsed.preco_centavos,
      foto_url: input.fotoUrl ?? null,
      disponivel: true,
      criado_em: nowIso(),
      atualizado_em: nowIso(),
    };
    await db.products.put(product);
    return product;
  }

  async updateProduct(
    productId: string,
    patch: Partial<ProductInput & { disponivel: boolean }>,
  ): Promise<void> {
    const update: Record<string, unknown> = { atualizado_em: nowIso() };
    if (patch.nome !== undefined) update.nome = patch.nome;
    if (patch.descricao !== undefined) update.descricao = patch.descricao;
    if (patch.precoCentavos !== undefined) {
      if (patch.precoCentavos < 0) throw new Error('Preço inválido.');
      update.preco_centavos = patch.precoCentavos;
    }
    if (patch.fotoUrl !== undefined) update.foto_url = patch.fotoUrl;
    if (patch.disponivel !== undefined) update.disponivel = patch.disponivel;
    await db.products.update(productId, update);
  }

  async deleteProduct(productId: string): Promise<void> {
    await db.products.delete(productId);
  }

  async placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
    if (!input.items || input.items.length === 0) {
      throw new Error('O pedido precisa de ao menos um item.');
    }
    if (input.items.length > 50) throw new Error('Pedido com itens demais.');
    const business = await db.businesses.get(input.businessId);
    if (!business) throw new Error('Comércio não encontrado.');
    if (business.status !== 'ativo') throw new Error('Comércio não está ativo.');

    // Total calculado no repositório a partir dos preços ATUAIS do banco —
    // nunca o total enviado pelo cliente.
    const orderItems: Order['itens'] = [];
    for (const item of input.items) {
      if (item.quantidade < 1 || item.quantidade > 99) {
        throw new Error('Quantidade inválida.');
      }
      const product = await db.products.get(item.product_id);
      if (!product || product.business_id !== input.businessId || !product.disponivel) {
        throw new Error('Produto indisponível ou inexistente.');
      }
      orderItems.push({
        product_id: product.id,
        nome: product.nome,
        preco_centavos: product.preco_centavos,
        quantidade: item.quantidade,
      });
    }
    const total = cartTotal(orderItems);
    const comissao = comissaoDoPedido(total);

    let pixCopiaCola: string | null = null;
    if (input.pagamento === 'pix' && business.pix_chave) {
      pixCopiaCola = buildPixPayload({
        pixKey: business.pix_chave,
        merchantName: business.nome,
        merchantCity: 'Francisco Dumont',
        amountCentavos: total,
        txid: `CHICOAI${Date.now().toString(36).toUpperCase()}`,
      });
    }

    const order: Order = {
      id: newId('PD'),
      business_id: input.businessId,
      customer_id: null,
      itens: orderItems,
      total_centavos: total,
      comissao_centavos: comissao,
      pagamento: input.pagamento,
      nome_cliente: input.nomeCliente,
      entrega: input.entrega,
      observacao: input.observacao,
      pix_copia_cola: pixCopiaCola,
      status: 'enviado',
      criado_em: nowIso(),
      atualizado_em: nowIso(),
    };
    await db.orders.put(order);
    return { order, pixCopiaCola };
  }

  async listOrdersOfBusiness(businessId: string): Promise<Order[]> {
    const orders = await db.orders.where('business_id').equals(businessId).toArray();
    return orders.sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  }

  async listMyOrders(): Promise<Order[]> {
    // Modo local: um só aparelho = todos os pedidos feitos nele.
    const orders = await db.orders.toArray();
    return orders.sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  }

  async updateOrderStatus(orderId: string, status: Order['status']): Promise<void> {
    await db.orders.update(orderId, { status, atualizado_em: nowIso() });
  }

  async listFavorites(): Promise<Business[]> {
    const favs = await db.favorites.toArray();
    const out: Business[] = [];
    for (const f of favs) {
      const b = await db.businesses.get(f.business_id);
      if (b && b.status === 'ativo') out.push(b);
    }
    return out.sort(byName);
  }

  async isFavorite(businessId: string): Promise<boolean> {
    return (await db.favorites.get(businessId)) !== undefined;
  }

  async toggleFavorite(businessId: string): Promise<boolean> {
    const exists = await db.favorites.get(businessId);
    if (exists) {
      await db.favorites.delete(businessId);
      return false;
    }
    await db.favorites.put({ business_id: businessId, criado_em: nowIso() });
    return true;
  }

  async submitMerchantRegistration(input: MerchantRegistrationInput): Promise<MerchantRegistration> {
    const parsed = merchantRegistrationSchema.parse(input);
    const id = newId('RG');
    const businessId = `FD-N${Date.now().toString(36)}`;
    // Categoria aberta: se o comerciante sugeriu um tipo novo, cria a
    // categoria na hora (o admin revisa na aprovação).
    let categoriaId = parsed.categoria_id;
    if (parsed.categoria_sugerida) {
      const slug = slugify(parsed.categoria_sugerida);
      const existing = await db.categories.get(slug);
      if (!existing) {
        const maxOrdem = (await db.categories.toArray()).reduce((m, c) => Math.max(m, c.ordem), 0);
        await db.categories.put({
          id: slug,
          nome: parsed.categoria_sugerida.trim(),
          icone: 'pin',
          ordem: maxOrdem + 1,
        });
      }
      categoriaId = slug;
    }
    const registration: MerchantRegistration = {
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
      status: 'pendente',
      motivo_rejeicao: null,
      criado_em: nowIso(),
    };
    const business: Business = {
      id: businessId,
      nome: registration.nome,
      categoria_id: categoriaId,
      descricao: registration.descricao,
      endereco: registration.endereco,
      bairro: registration.bairro,
      cep: '39387-000',
      latitude: null,
      longitude: null,
      place_id: null,
      telefone: registration.telefone,
      whatsapp: registration.whatsapp,
      instagram: null,
      facebook: null,
      website: null,
      pix_chave: registration.pix_chave,
      pix_tipo: registration.pix_tipo,
      horario: null,
      horario_original: registration.horario_texto,
      foto_url: null,
      verificado: false,
      status: 'pendente',
      plano_status: 'trial',
      plano_ate: null,
      fonte: 'cadastro do comerciante',
      observacao: `Cadastro via app por ${registration.nome_contato ?? 'comerciante'} (registro ${id}).`,
      visualizacoes: 0,
      cliques_whatsapp: 0,
      criado_em: nowIso(),
      atualizado_em: nowIso(),
    };
    await db.transaction('rw', [db.businesses, db.registrations, db.categories], async () => {
      await db.registrations.put(registration);
      await db.businesses.put(business);
    });
    // Lembra que este negócio é deste aparelho (modo local, sem conta) para
    // o painel do comerciante.
    try {
      const mine = JSON.parse(localStorage.getItem(MY_BUSINESSES_KEY) ?? '[]') as string[];
      if (!mine.includes(businessId)) {
        mine.push(businessId);
        localStorage.setItem(MY_BUSINESSES_KEY, JSON.stringify(mine));
      }
    } catch {
      // localStorage indisponível (modo privado) — o painel fica sem o vínculo.
    }
    return registration;
  }

  async listMyBusinesses(): Promise<Business[]> {
    // Modo local: sem conta — "meus negócios" são os cadastrados neste
    // aparelho (ids salvos ao enviar o cadastro).
    let ids: string[] = [];
    try {
      ids = JSON.parse(localStorage.getItem(MY_BUSINESSES_KEY) ?? '[]') as string[];
    } catch {
      ids = [];
    }
    const out: Business[] = [];
    for (const id of ids) {
      const b = await db.businesses.get(id);
      if (b) out.push(b);
    }
    return out.sort(byName);
  }

  async listPendingBusinesses(): Promise<Business[]> {
    const all = await db.businesses.where('status').equals('pendente').toArray();
    return all.sort(byName);
  }

  async listPendingRegistrations(): Promise<MerchantRegistration[]> {
    return db.registrations.where('status').equals('pendente').toArray();
  }

  async approveBusiness(id: string): Promise<void> {
    await db.businesses.where('id').equals(id).modify((b) => {
      b.status = 'ativo';
      b.verificado = true;
      b.atualizado_em = nowIso();
    });
    const regs = await db.registrations.where('business_id').equals(id).toArray();
    for (const reg of regs) {
      await db.registrations.update(reg.id, { status: 'aprovado' });
    }
  }

  async rejectBusiness(id: string, motivo: string): Promise<void> {
    await db.businesses.where('id').equals(id).modify((b) => {
      b.status = 'inativo';
      b.atualizado_em = nowIso();
    });
    const regs = await db.registrations.where('business_id').equals(id).toArray();
    for (const reg of regs) {
      await db.registrations.update(reg.id, { status: 'rejeitado', motivo_rejeicao: motivo });
    }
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
      >
    >,
  ): Promise<void> {
    await db.businesses.update(id, { ...patch, atualizado_em: nowIso() });
  }

  async addCategory(nome: string, icone = 'pin'): Promise<CategoryRecord> {
    const id = slugify(nome);
    const existing = await db.categories.get(id);
    if (existing) return existing;
    const maxOrdem = (await db.categories.toArray()).reduce((m, c) => Math.max(m, c.ordem), 0);
    const record: CategoryRecord = { id, nome: nome.trim(), icone, ordem: maxOrdem + 1 };
    await db.categories.put(record);
    return record;
  }

  async listEvents(): Promise<BusinessEvent[]> {
    const events = await db.events.toArray();
    return events.sort((a, b) => (a.data ?? '9999').localeCompare(b.data ?? '9999'));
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
    const ativos = await db.businesses.where('status').equals('ativo').toArray();
    const pendentes = await db.businesses.where('status').equals('pendente').count();
    const ofertas = await this.listActiveOffers();
    const favoritos = await db.favorites.count();
    const pedidos = await db.orders.toArray();
    const categories = await this.listCategories();
    const porCategoria = categories
      .map((c) => ({
        categoria_id: c.id,
        total: ativos.filter((b) => b.categoria_id === c.id).length,
      }))
      .filter((x) => x.total > 0);
    return {
      totalAtivos: ativos.length,
      totalPendentes: pendentes,
      totalOfertasAtivas: ofertas.length,
      totalFavoritos: favoritos,
      totalCliquesWhatsapp: ativos.reduce((s, b) => s + b.cliques_whatsapp, 0),
      totalVisualizacoes: ativos.reduce((s, b) => s + b.visualizacoes, 0),
      totalPedidos: pedidos.length,
      totalComissoesCentavos: pedidos.reduce((s, o) => s + o.comissao_centavos, 0),
      porCategoria,
    };
  }
}

export const localRepo = new LocalRepository();

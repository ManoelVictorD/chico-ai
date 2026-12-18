// Diretório e catálogo (negócios, categorias, ofertas, produtos).
// Camada do repositório Supabase extraída de supabase-repo.ts
// (monolito >800 linhas, A107) sem mudar comportamento: a classe
// final em supabase-repo.ts herda todas as camadas e continua
// implementando DirectoryRepository.

import { isOpenNow } from '../lib/hours';
import { searchBusinesses } from '../lib/search';
import { CATEGORIES, type Business, type CategoryRecord, type Offer, type Product } from '../lib/types';
import { offerSchema, productSchema, type OfferInput, type ProductInput as ProductValidationInput } from './validation';
import type { ProductInput } from './repository';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mustClient, toBusiness, toProduct, toOffer, toCategory } from './supabase-mappers';

export class SupabaseDirectoryRepo {
  readonly mode = 'supabase' as const;

  protected client(): SupabaseClient {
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
}

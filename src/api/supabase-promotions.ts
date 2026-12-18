// Cupons, promoções, ajuda, suporte e push.
// Camada do repositório Supabase extraída de supabase-repo.ts
// (monolito >800 linhas, A107) sem mudar comportamento: a classe
// final em supabase-repo.ts herda todas as camadas e continua
// implementando DirectoryRepository.

import { type Business, type Coupon, type HelpArticle, type PrecoVigente, type Promotion, type PushSubscriptionRecord, type SupportTicket } from '../lib/types';
import { toBusiness, toCoupon, toPromotion } from './supabase-mappers';
import { SupabaseOrdersRepo } from './supabase-orders';

export class SupabasePromotionsRepo extends SupabaseOrdersRepo {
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
}

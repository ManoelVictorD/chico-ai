// Motoboys, entregas e favoritos.
// Camada do repositório Supabase extraída de supabase-repo.ts
// (monolito >800 linhas, A107) sem mudar comportamento: a classe
// final em supabase-repo.ts herda todas as camadas e continua
// implementando DirectoryRepository.

import { type Business, type Courier, type CourierLocation, type Delivery, type DeliveryStatus, type DeliveryType } from '../lib/types';
import { courierSchema, formatPhoneE164, type CourierInput } from './validation';
import { toBusiness, toCourier, toDelivery } from './supabase-mappers';
import { SupabasePromotionsRepo } from './supabase-promotions';

export class SupabaseCouriersRepo extends SupabasePromotionsRepo {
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
}

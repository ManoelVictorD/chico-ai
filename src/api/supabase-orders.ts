// Pedidos, chat e reclamações.
// Camada do repositório Supabase extraída de supabase-repo.ts
// (monolito >800 linhas, A107) sem mudar comportamento: a classe
// final em supabase-repo.ts herda todas as camadas e continua
// implementando DirectoryRepository.

import { buildPixPayload } from '../lib/pix';
import { type Complaint, type ComplaintCategory, type ComplaintEvent, type ComplaintResolutionOption, type Order, type OrderMessage, type OrderStatus, type OrderStatusHistory } from '../lib/types';
import type { PlaceOrderInput, PlaceOrderResult } from './repository';
import { toOrder, toComplaint } from './supabase-mappers';
import { SupabaseDirectoryRepo } from './supabase-directory';

export class SupabaseOrdersRepo extends SupabaseDirectoryRepo {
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
}

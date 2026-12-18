// Conversores linha-do-banco → domínio + cliente obrigatório.
// Extraído de supabase-repo.ts (monolito >800 linhas, A107) sem
// mudar comportamento.

import { getSupabase } from '../lib/supabase';
import { type Business, type CategoryRecord, type Complaint, type Coupon, type Courier, type Delivery, type Offer, type Order, type Product, type Promotion } from '../lib/types';
import type { SupabaseClient } from '@supabase/supabase-js';

export function mustClient(): SupabaseClient {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.');
  return client;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export function toBusiness(row: Record<string, unknown>): Business {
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

export function toProduct(row: Record<string, unknown>): Product {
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

export function toOffer(row: Record<string, unknown>): Offer {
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

export function toOrder(row: Record<string, unknown>): Order {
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

export function toComplaint(row: Record<string, unknown>): Complaint {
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

export function toCoupon(row: Record<string, unknown>): Coupon {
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

export function toPromotion(row: Record<string, unknown>): Promotion {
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

export function toCourier(row: Record<string, unknown>): Courier {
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

export function toDelivery(row: Record<string, unknown>): Delivery {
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

export function toCategory(row: Record<string, unknown>): CategoryRecord {
  return {
    id: row.id as string,
    nome: row.nome as string,
    icone: row.icone as string,
    ordem: row.ordem as number,
  };
}

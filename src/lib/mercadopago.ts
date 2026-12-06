// Mercado Pago — cartão online (Checkout Pro).
//
// COMO FUNCIONA (iFood usa o mesmo modelo: o pagamento por cartão vai
// para o gateway do parceiro):
// 1. O comerciante cadastra a chave PÚBLICA do Mercado Pago dele e a
//    taxa (%) da conta dele ("Seu negócio > Custos" no Mercado Pago).
//    A chave pública é pública por desenho — o segredo (access token)
//    fica no Vault do Supabase e NUNCA vem para o cliente.
// 2. No checkout, o cliente escolhe "Cartão online (Mercado Pago)".
//    O pedido é criado no Supabase (total calculado no servidor).
// 3. O app chama a Edge Function `create-mp-preference`, que cria a ORDER
//    no Mercado Pago (Orders API — Checkout Pro via Orders) com o access
//    token do comerciante e devolve a URL de checkout (checkout_url). O
//    cliente é redirecionado para o Mercado Pago e paga lá (cartão, sem o
//    app tocar no cartão). O nome da função e o campo `init_point` foram
//    mantidos por compatibilidade — o valor agora é o checkout_url da order.
// 4. O Mercado Pago avisa o webhook (`mp-webhook`), que confirma o
//    pagamento e atualiza o pedido para "confirmado".
//
// TAXA (explícita, sempre): a taxa é do MERCADO PAGO, cobrada do
// COMÉRCIO (o cliente paga o mesmo total). Tabela publicada do Checkout
// (dez/2026, fontes: mercadopago.com.br e comparativos verificados):
// cartão à vista 4,98% (na hora), 4,48% (14 dias) ou 2,95% (30 dias);
// Pix 0,99%. A taxa QUE VALE é a da conta do comerciante — ela varia
// por prazo, faturamento e conta. Por isso a taxa é configurável por
// comércio (`mp_taxa_percentual`) e exibida no checkout antes de pagar.
// Sem taxa configurada, o cartão online fica indisponível.
//
// SEGURANÇA / PCI: o app NUNCA vê número de cartão, CVV ou senha —
// o pagamento acontece na página do Mercado Pago. Sem PCI DSS no escopo
// do app (o cartão é processado pelo gateway, não por nós).

import { getSupabase } from './supabase';
import type { Business, Order } from './types';

/** Taxas publicadas do Checkout Pro (dez/2026) — referência. A taxa que
 *  vale é a da conta do comerciante ("Seu negócio > Custos"). */
export const MP_TAXAS_PUBLICADAS = {
  cartao_a_vista_na_hora: 4.98,
  cartao_a_vista_14_dias: 4.48,
  cartao_a_vista_30_dias: 2.95,
  pix: 0.99,
} as const;

/** Taxa do Mercado Pago sobre um pedido, em centavos (o que o comércio
 *  paga ao gateway; o cliente paga o mesmo total). */
export function mpFeeCentavos(totalCentavos: number, taxaPercentual: number): number {
  if (totalCentavos <= 0 || taxaPercentual <= 0) return 0;
  return Math.round((totalCentavos * taxaPercentual) / 100);
}

/** Valor líquido que o comércio recebe após a taxa do Mercado Pago. */
export function mpValorLiquidoCentavos(totalCentavos: number, taxaPercentual: number): number {
  return totalCentavos - mpFeeCentavos(totalCentavos, taxaPercentual);
}

/** O cartão online está disponível para este comércio? Exige: MP ativo,
 *  chave pública, taxa configurada E access token no Vault (admin). */
export function mpCheckoutDisponivel(business: Business): boolean {
  return (
    business.mp_ativo &&
    Boolean(business.mp_public_key?.trim()) &&
    business.mp_taxa_percentual !== null &&
    business.mp_taxa_percentual !== undefined &&
    business.mp_access_token_configurado
  );
}

/** Por que o cartão online NÃO está disponível (mensagem para o cliente
 *  e para o comerciante). Null = disponível. */
export function mpIndisponivelMotivo(business: Business): string | null {
  if (!business.mp_ativo) return 'O comércio ainda não ativou o pagamento por cartão online.';
  if (!business.mp_public_key?.trim()) return 'O comércio ainda não cadastrou a chave do Mercado Pago.';
  if (business.mp_taxa_percentual === null || business.mp_taxa_percentual === undefined) {
    return 'O comércio ainda não configurou a taxa do Mercado Pago.';
  }
  if (!business.mp_access_token_configurado) {
    return 'O pagamento por cartão ainda está sendo ativado pelo administrador. Use Pix ou pague na entrega.';
  }
  return null;
}

export interface MpCheckoutResult {
  /** URL do checkout do Mercado Pago (checkout_url da order) — redirecionar o cliente. */
  init_point: string;
  /** Id da order criada no Mercado Pago (para acompanhar). */
  preference_id: string;
}

/** Cria a order de checkout no Mercado Pago (Orders API, via Edge Function)
 *  e devolve a URL para onde o cliente deve ser redirecionado. O pedido já
 *  precisa existir (criado pelo placeOrder com pagamento='cartao_online'). */
export async function createMercadoPagoCheckout(order: Order): Promise<MpCheckoutResult> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { data, error } = await client.functions.invoke('create-mp-preference', {
    body: {
      order_id: order.id,
      origin: window.location.origin,
    },
  });
  if (error) throw new Error(`Não foi possível abrir o pagamento com cartão: ${error.message}`);
  const result = data as { init_point?: string; preference_id?: string; error?: string } | null;
  if (!result || result.error || !result.init_point || !result.preference_id) {
    throw new Error(result?.error ?? 'O Mercado Pago não devolveu o link de pagamento.');
  }
  return { init_point: result.init_point, preference_id: result.preference_id };
}

/** Resultado do retorno do Mercado Pago (lido da URL após o pagamento). */
export type MpReturnStatus = 'aprovado' | 'pendente' | 'recusado' | null;

/** Lê o status de retorno do Mercado Pago no hash da URL
 *  (#/pedidos?mp=aprovado). O webhook é quem confirma de fato — o retorno
 *  só informa o cliente; o status do pedido vem do banco. */
export function lerRetornoMercadoPago(hash: string): MpReturnStatus {
  const query = hash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  const mp = params.get('mp');
  if (mp === 'aprovado' || mp === 'pendente' || mp === 'recusado') return mp;
  return null;
}

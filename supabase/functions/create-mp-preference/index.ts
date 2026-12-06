// Edge Function: create-mp-preference
// Cria a preferência de checkout do Mercado Pago para um pedido com
// pagamento='cartao_online' e devolve o init_point (URL de pagamento).
//
// SEGURANÇA:
// - Só o DONO do pedido pode chamar (JWT do usuário; customer_id = auth.uid()).
// - O pedido precisa estar 'enviado' e com pagamento 'cartao_online'.
// - O access token do comerciante é lido do Vault (vault.decrypted_secrets)
//   com service_role — NUNCA vai para o cliente e nunca é logado.
// - O total cobrado é o total DO BANCO (order.total_centavos), nunca o
//   que o cliente envia. Os itens vêm do snapshot do pedido.
// - Idempotente: se o pedido já tem preferência, devolve a mesma (o cliente
//   pode ter fechado a aba do Mercado Pago e precisa reabrir o pagamento).
//
// Segredos da função (supabase secrets set):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface OrderRow {
  id: string;
  business_id: string;
  customer_id: string | null;
  itens: { product_id: string; nome: string; preco_centavos: number; quantidade: number }[];
  total_centavos: number;
  pagamento: string;
  nome_cliente: string | null;
  status: string;
  mp_preference_id: string | null;
  mp_init_point: string | null;
}

interface BusinessRow {
  id: string;
  nome: string;
  mp_public_key: string | null;
  mp_taxa_percentual: number | null;
  mp_ativo: boolean;
  mp_access_token_vault_id: string | null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Autentica o chamador (o JWT vem no Authorization do invoke).
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) {
      return json({ error: 'Não autenticado.' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const orderId = String(body.order_id ?? '');
    const origin = String(body.origin ?? '').replace(/\/$/, '');
    if (!orderId || !origin) {
      return json({ error: 'Pedido ou origem inválidos.' }, 400);
    }

    // 2. Carrega o pedido e valida: dono, pagamento e status.
    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();
    if (orderError || !order) {
      return json({ error: 'Pedido não encontrado.' }, 404);
    }
    const o = order as unknown as OrderRow;
    if (o.customer_id !== user.id) {
      return json({ error: 'Este pedido não é seu.' }, 403);
    }
    if (o.pagamento !== 'cartao_online') {
      return json({ error: 'Este pedido não é por cartão online.' }, 400);
    }
    if (o.status !== 'enviado') {
      return json({ error: 'Este pedido já foi processado.' }, 400);
    }
    // Idempotência: preferência já criada → devolve a mesma.
    if (o.mp_preference_id && o.mp_init_point) {
      return json({ init_point: o.mp_init_point, preference_id: o.mp_preference_id });
    }

    // 3. Carrega o comércio e valida a configuração do Mercado Pago.
    const { data: business, error: bizError } = await admin
      .from('businesses')
      .select('id, nome, mp_public_key, mp_taxa_percentual, mp_ativo, mp_access_token_vault_id')
      .eq('id', o.business_id)
      .single();
    if (bizError || !business) {
      return json({ error: 'Comércio não encontrado.' }, 404);
    }
    const b = business as unknown as BusinessRow;
    if (!b.mp_ativo || !b.mp_public_key || b.mp_taxa_percentual === null || !b.mp_access_token_vault_id) {
      return json({ error: 'Este comércio ainda não configurou o pagamento por cartão online.' }, 400);
    }

    // 4. Lê o access token do Vault (só a função, com service_role, vê o segredo).
    const { data: secret, error: secretError } = await admin
      .from('vault.decrypted_secrets')
      .select('decrypted_secret')
      .eq('id', b.mp_access_token_vault_id)
      .single();
    const accessToken = (secret as { decrypted_secret?: string } | null)?.decrypted_secret;
    if (secretError || !accessToken) {
      return json({ error: 'O Mercado Pago deste comércio ainda não foi ativado pelo administrador.' }, 400);
    }

    // 5. Monta os itens da preferência a partir do snapshot do pedido.
    //    O total do Mercado Pago precisa bater com o total do pedido: a
    //    diferença (taxa de entrega) entra como item próprio.
    const items = o.itens.map((it) => ({
      id: it.product_id,
      title: it.nome.slice(0, 100),
      quantity: it.quantidade,
      unit_price: it.preco_centavos / 100,
      currency_id: 'BRL',
    }));
    const subtotalCentavos = o.itens.reduce((acc, it) => acc + it.preco_centavos * it.quantidade, 0);
    const taxaEntregaCentavos = o.total_centavos - subtotalCentavos;
    if (taxaEntregaCentavos > 0) {
      items.push({
        id: 'taxa_entrega',
        title: 'Taxa de entrega',
        quantity: 1,
        unit_price: taxaEntregaCentavos / 100,
        currency_id: 'BRL',
      });
    }

    const preference = {
      items,
      payer: {
        name: (o.nome_cliente ?? 'Cliente Chico Aí').slice(0, 100),
        email: user.email ?? undefined,
      },
      back_urls: {
        success: `${origin}/#/pedidos?mp=aprovado`,
        failure: `${origin}/#/pedidos?mp=recusado`,
        pending: `${origin}/#/pedidos?mp=pendente`,
      },
      auto_return: 'approved',
      notification_url: `${supabaseUrl}/functions/v1/mp-webhook`,
      external_reference: o.id,
      statement_descriptor: 'CHICO AI',
    };

    const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(preference),
    });
    if (!mpRes.ok) {
      const detail = await mpRes.text();
      console.error('Mercado Pago recusou a preferência:', mpRes.status, detail.slice(0, 300));
      return json({ error: 'O Mercado Pago recusou o checkout. Confira a configuração do comércio e tente de novo.' }, 502);
    }
    const mpData = await mpRes.json() as { id: string; init_point: string };
    if (!mpData.id || !mpData.init_point) {
      return json({ error: 'O Mercado Pago não devolveu o link de pagamento.' }, 502);
    }

    // 6. Grava a preferência no pedido (para acompanhar e reabrir).
    await admin
      .from('orders')
      .update({ mp_preference_id: mpData.id, mp_init_point: mpData.init_point })
      .eq('id', o.id);

    return json({ init_point: mpData.init_point, preference_id: mpData.id });
  } catch (err) {
    console.error('create-mp-preference falhou:', err);
    return json({ error: 'Não foi possível abrir o pagamento com cartão.' }, 500);
  }
});

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

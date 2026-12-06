// Edge Function: create-mp-preference
// Cria a ORDER de checkout do Mercado Pago (Orders API — Checkout Pro via
// Orders) para um pedido com pagamento='cartao_online' e devolve o
// checkout_url (URL de pagamento) para redirecionar o comprador.
//
// MIGRAÇÃO (2026-12-06): a API de Preferências é LEGADO — o Mercado Pago
// confirma que ela continua suportada, mas as novas funcionalidades só
// chegam na Orders API e integrações novas devem usar Orders. Esta função
// foi reescrita de POST /checkout/preferences para POST /v1/orders.
// O NOME da função e o CONTRATO de resposta foram mantidos de propósito
// ({ init_point, preference_id }) para o frontend não mudar:
//   - init_point = checkout_url da order (para onde o cliente é redirecionado)
//   - preference_id = id da order no Mercado Pago (ex.: ORD...)
// As colunas do pedido também foram mantidas (sem migração de banco):
//   - mp_preference_id guarda o ID DA ORDER (não mais o id da preferência)
//   - mp_init_point guarda o checkout_url da order
//
// NOTIFICAÇÕES (importante): a Orders API NÃO usa `notification_url` na
// criação da order. O webhook precisa estar configurado no painel do
// Mercado Pago (Suas integrações → aplicação → Webhooks → Configurar
// notificações), com a URL
//   https://cwxqpvwrzsqqgekzwkwl.supabase.co/functions/v1/mp-webhook
// e os eventos "Order (Mercado Pago)" (tópico `orders`) e "Payments"
// (tópico `payment`) ativados, em Teste e em Produção. Sem isso o
// mp-webhook não recebe as atualizações da order. O segredo de assinatura
// é o da aplicação (o mesmo que o comerciante cadastra no Vault).
//
// SEGURANÇA:
// - Só o DONO do pedido pode chamar (JWT do usuário; customer_id = auth.uid()).
// - O pedido precisa estar 'enviado' e com pagamento 'cartao_online'.
// - O access token do comerciante é lido do Vault (vault.decrypted_secrets)
//   com service_role — NUNCA vai para o cliente e nunca é logado.
// - O total cobrado é o total DO BANCO (order.total_centavos), nunca o
//   que o cliente envia. Os itens vêm do snapshot do pedido.
// - Idempotente: se o pedido já tem order, devolve a mesma (o cliente
//   pode ter fechado a aba do Mercado Pago e precisa reabrir o pagamento).
//   A chamada ao MP usa X-Idempotency-Key determinística por pedido
//   ("mp-order:<order_id>") — um retry depois de um timeout devolve a
//   mesma order em vez de criar uma duplicata.
// - Retry com backoff nas chamadas ao Mercado Pago (resiliência): uma
//   falha transitória (rede, 5xx) não derruba o checkout — tenta de novo.
// - CORS restrito à origem do app (não '*').
// - Rate limiting em nível de aplicação (B8, migração 014): 10 chamadas/min
//   por usuário (tabela rate_limit_buckets via RPC check_rate_limit);
//   excedeu → 429 com Retry-After. Allowlist de IP NÃO se aplica aqui —
//   a função é chamada pelo app, de qualquer IP de cliente (ver
//   docs/seguranca.md — a allowlist só vale para os webhooks do MP).
// - Limite de payload (A20): body > 64 KB → 413.
//
// Segredos da função (supabase secrets set):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const APP_ORIGINS = [
  'https://manoelvictord.github.io',
  'http://localhost:5173',
];

// Rate limiting em nível de aplicação (B8 — migração 014): 10 chamadas/min
// por usuário. Limite de payload (A20): body > 64 KB → 413.
const MAX_BODY_BYTES = 65536;
const RATE_LIMIT = 10;
const RATE_WINDOW_SECONDS = 60;

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = APP_ORIGINS.includes(origin) ? origin : APP_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

/** Rate limiting em nível de aplicação (B8 — o Free não tem limitador de
 *  plataforma nas Edge Functions). Contador por chave + janela fixa no
 *  banco (tabela rate_limit_buckets, migração 014, via RPC
 *  check_rate_limit). Se o RPC falhar, permite e registra (fail-open
 *  documentado): o JWT + a checagem de dono continuam valendo, e bloquear
 *  todo checkout por uma falha do limitador seria pior que permitir.
 *  Excedeu → 429 com Retry-After. */
async function checkRateLimit(
  admin: SupabaseClient,
  key: string,
): Promise<{ allowed: boolean; retryAfter: number }> {
  try {
    const { data, error } = await admin.rpc('check_rate_limit', {
      p_chave: key,
      p_limite: RATE_LIMIT,
      p_janela_segundos: RATE_WINDOW_SECONDS,
    });
    if (error) {
      console.error('rate-limit: RPC falhou (fail-open):', error.message);
      return { allowed: true, retryAfter: 0 };
    }
    return { allowed: data === true, retryAfter: RATE_WINDOW_SECONDS };
  } catch (err) {
    console.error('rate-limit: erro (fail-open):', err);
    return { allowed: true, retryAfter: 0 };
  }
}

/** fetch com retry e backoff exponencial (falha transitória não derruba). */
async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  let lastError: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status >= 500 && i < attempts - 1) {
        await sleep(500 * 2 ** i);
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) await sleep(500 * 2 ** i);
    }
  }
  throw lastError ?? new Error('Falha ao chamar o Mercado Pago.');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Centavos → string de reais com 2 casas ("123.45"). A Orders API exige
 *  total_amount e unit_price como string; como todos os valores são
 *  centavos inteiros, a soma dos itens bate exatamente com o total. */
function reaisString(centavos: number): string {
  return (centavos / 100).toFixed(2);
}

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
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers });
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
      return json({ error: 'Não autenticado.' }, 401, headers);
    }

    // Rate limiting por usuário (antes de qualquer trabalho pesado).
    const { allowed, retryAfter } = await checkRateLimit(admin, `mp-order:${user.id}`);
    if (!allowed) {
      return json(
        { error: 'Muitas tentativas. Aguarde um minuto e tente de novo.' },
        429,
        { ...headers, 'Retry-After': String(retryAfter) },
      );
    }

    // Limite de payload (A20).
    const contentLength = Number(req.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return json({ error: 'Requisição muito grande.' }, 413, headers);
    }

    const body = await req.json().catch(() => ({}));
    const orderId = String(body.order_id ?? '');
    const origin = String(body.origin ?? '').replace(/\/$/, '');
    if (!orderId || !origin) {
      return json({ error: 'Pedido ou origem inválidos.' }, 400, headers);
    }

    // 2. Carrega o pedido e valida: dono, pagamento e status.
    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();
    if (orderError || !order) {
      return json({ error: 'Pedido não encontrado.' }, 404, headers);
    }
    const o = order as unknown as OrderRow;
    if (o.customer_id !== user.id) {
      return json({ error: 'Este pedido não é seu.' }, 403, headers);
    }
    if (o.pagamento !== 'cartao_online') {
      return json({ error: 'Este pedido não é por cartão online.' }, 400, headers);
    }
    if (o.status !== 'enviado') {
      return json({ error: 'Este pedido já foi processado.' }, 400, headers);
    }
    // Idempotência: order já criada → devolve a mesma.
    if (o.mp_preference_id && o.mp_init_point) {
      return json({ init_point: o.mp_init_point, preference_id: o.mp_preference_id }, 200, headers);
    }

    // 3. Carrega o comércio e valida a configuração do Mercado Pago.
    const { data: business, error: bizError } = await admin
      .from('businesses')
      .select('id, nome, mp_public_key, mp_taxa_percentual, mp_ativo, mp_access_token_vault_id')
      .eq('id', o.business_id)
      .single();
    if (bizError || !business) {
      return json({ error: 'Comércio não encontrado.' }, 404, headers);
    }
    const b = business as unknown as BusinessRow;
    if (!b.mp_ativo || !b.mp_public_key || b.mp_taxa_percentual === null || !b.mp_access_token_vault_id) {
      return json({ error: 'Este comércio ainda não configurou o pagamento por cartão online.' }, 400, headers);
    }

    // 4. Lê o access token do Vault (só a função, com service_role, vê o segredo).
    const { data: secret, error: secretError } = await admin
      .from('vault.decrypted_secrets')
      .select('decrypted_secret')
      .eq('id', b.mp_access_token_vault_id)
      .single();
    const accessToken = (secret as { decrypted_secret?: string } | null)?.decrypted_secret;
    if (secretError || !accessToken) {
      return json({ error: 'O Mercado Pago deste comércio ainda não foi ativado pelo administrador.' }, 400, headers);
    }

    // 5. Monta os itens da order a partir do snapshot do pedido.
    //    O total da order precisa bater com o total do pedido: a
    //    diferença (taxa de entrega) entra como item próprio.
    const items = o.itens.map((it) => ({
      external_code: it.product_id.slice(0, 100),
      title: it.nome.slice(0, 100),
      quantity: it.quantidade,
      unit_price: reaisString(it.preco_centavos),
    }));
    const subtotalCentavos = o.itens.reduce((acc, it) => acc + it.preco_centavos * it.quantidade, 0);
    const taxaEntregaCentavos = o.total_centavos - subtotalCentavos;
    if (taxaEntregaCentavos > 0) {
      items.push({
        external_code: 'taxa_entrega',
        title: 'Taxa de entrega',
        quantity: 1,
        unit_price: reaisString(taxaEntregaCentavos),
      });
    }

    // 6. Cria a order (Checkout Pro via Orders API).
    //    X-Idempotency-Key determinística por pedido: um retry depois de
    //    um timeout devolve a mesma order em vez de criar uma duplicata.
    const mpOrder = {
      type: 'online',
      processing_mode: 'manual',
      total_amount: reaisString(o.total_centavos),
      external_reference: o.id,
      description: `Chico Aí — Pedido ${o.id.slice(0, 8)}`,
      ...(user.email ? { payer: { email: user.email } } : {}),
      items,
      config: {
        statement_descriptor: 'CHICO AI',
        online: {
          success_url: `${origin}/#/pedidos?mp=aprovado`,
          failure_url: `${origin}/#/pedidos?mp=recusado`,
          pending_url: `${origin}/#/pedidos?mp=pendente`,
          auto_return: 'approved',
        },
      },
    };

    const mpRes = await fetchWithRetry('https://api.mercadopago.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Idempotency-Key': `mp-order:${o.id}`,
      },
      body: JSON.stringify(mpOrder),
    });
    if (!mpRes.ok) {
      const detail = await mpRes.text();
      console.error('Mercado Pago recusou a order:', mpRes.status, detail.slice(0, 300));
      return json({ error: 'O Mercado Pago recusou o checkout. Confira a configuração do comércio e tente de novo.' }, 502, headers);
    }
    const mpData = await mpRes.json() as { id: string; checkout_url: string };
    if (!mpData.id || !mpData.checkout_url) {
      return json({ error: 'O Mercado Pago não devolveu o link de pagamento.' }, 502, headers);
    }

    // 7. Grava a order no pedido (para acompanhar e reabrir).
    //    mp_preference_id guarda o ID DA ORDER; mp_init_point, o checkout_url.
    await admin
      .from('orders')
      .update({ mp_preference_id: mpData.id, mp_init_point: mpData.checkout_url })
      .eq('id', o.id);

    return json({ init_point: mpData.checkout_url, preference_id: mpData.id }, 200, headers);
  } catch (err) {
    console.error('create-mp-preference falhou:', err);
    return json({ error: 'Não foi possível abrir o pagamento com cartão.' }, 500, headers);
  }
});

function json(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

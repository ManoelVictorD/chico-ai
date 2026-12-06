// Edge Function: mp-refund
// Executa o REEMBOLSO CONSENSUAL no Mercado Pago (estorno do valor do item)
// — POST /v1/payments/{payment_id}/refunds — SÓ quando os dois
// consentimentos já estão registrados na reclamação.
//
// FLUXO (decidido pelo Manoel, 2026-12-06; migração 007):
//   comerciante escolhe "devolver o valor" (consentimento dele, via
//   resolve_complaint) → cliente confirma que aceita (consentimento dele,
//   via confirm_complaint_refund) → reclamação 'resolvida' com
//   devolucao_status='pendente' → ESTA função executa o estorno no MP e
//   marca devolucao_status='executada' + devolucao_mp_refund_id; o pedido
//   vai para 'reembolsado' quando ainda está 'em_disputa' (migração 015 —
//   mesma regra do caminho Pix via confirm_refund_sent).
// Sem os dois consentimentos, NÃO há devolução em dinheiro — a função
// recusa (400). Sem pagamento MP (pedido Pix/dinheiro), não há o que
// estornar no MP: devolução Pix é manual e se confirma por
// confirm_refund_sent (a função recusa forma 'pix' com 400).
//
// SEGURANÇA:
// - Só o DONO do comércio (ou admin) pode chamar (JWT do usuário).
// - O access token do comerciante é lido do Vault com service_role —
//   NUNCA vai para o cliente e nunca é logado.
// - O valor é o DO BANCO (complaints.devolucao_valor_centavos, server-side),
//   nunca o que o cliente envia. O valor é PARCIAL (só o item) — o MP
//   aceita reembolso parcial com {"amount": ...}.
// - Idempotente em DUAS camadas: (1) se a reclamação já tem
//   devolucao_mp_refund_id, devolve o reembolso existente SEM chamar o MP;
//   (2) a chamada ao MP usa X-Idempotency-Key = "mp-refund:<complaint_id>"
//   (o MP deduplica — um retry não cria um segundo reembolso). A gravação
//   no banco é condicional (só quando devolucao_status='pendente').
// - HMAC/assinatura interna: NÃO se aplica aqui — esta função NÃO é um
//   webhook (não recebe notificação do MP). A autenticação é o JWT do
//   Supabase + a checagem de dono/admin. O HMAC-SHA256 (x-signature)
//   continua sendo a validação dos webhooks (mp-webhook,
//   mp-subscription-webhook).
// - Erro estruturado, sem vazar dado sensível: o detalhe do MP é logado
//   truncado no servidor e NUNCA devolvido ao cliente.
// - Rate limiting em nível de aplicação (B8): 5 chamadas/min por usuário
//   (tabela rate_limit_buckets, migração 014, via RPC check_rate_limit).
//   Excedeu → 429 com Retry-After. CORS restrito à origem do app.
// - Limite de payload (A20): body > 64 KB → 413.
//
// Segredos da função (supabase secrets set):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// (O access token do MP é POR COMERCIANTE, no Vault — não há segredo
//  global. Não há MP_WEBHOOK_SECRET aqui: esta função não valida webhook.)
//
// DEPLOY (de outro agente — precisa do access token do Supabase):
//   supabase functions deploy mp-refund
//   supabase secrets set SUPABASE_URL=https://cwxqpvwrzsqqgekzwkwl.supabase.co
//   supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<service_role key>
//   (a service_role key NUNCA vai para o código nem para o cliente.)

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const APP_ORIGINS = [
  'https://manoelvictord.github.io',
  'http://localhost:5173',
];

const MAX_BODY_BYTES = 65536;
const RATE_LIMIT = 5; // chamadas por minuto, por usuário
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
 *  todo reembolso por uma falha do limitador seria pior que permitir.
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

/** fetch com retry e backoff exponencial (falha transitória não derruba).
 *  O retry usa SEMPRE a mesma X-Idempotency-Key — o MP deduplica, então
 *  um retry depois de um 5xx nunca cria um segundo reembolso. */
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

interface ComplaintRow {
  id: string;
  order_id: string;
  business_id: string;
  customer_id: string;
  status: string;
  consentimento_comerciante: boolean;
  consentimento_cliente: boolean;
  devolucao_valor_centavos: number | null;
  devolucao_forma: string | null;
  devolucao_status: string;
  devolucao_mp_refund_id: string | null;
}

interface OrderRow {
  id: string;
  total_centavos: number;
  pagamento: string;
  mp_payment_id: string | null;
  mp_status: string | null;
}

interface BusinessRow {
  id: string;
  owner_id: string;
  nome: string;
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

    // 2. Rate limiting por usuário (antes de qualquer trabalho pesado).
    const { allowed, retryAfter } = await checkRateLimit(admin, `refund:${user.id}`);
    if (!allowed) {
      return json(
        { error: 'Muitas tentativas. Aguarde um minuto e tente de novo.' },
        429,
        { ...headers, 'Retry-After': String(retryAfter) },
      );
    }

    // 3. Limite de payload (A20) + corpo.
    const contentLength = Number(req.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return json({ error: 'Requisição muito grande.' }, 413, headers);
    }
    const body = await req.json().catch(() => ({}));
    const complaintId = String(body.complaint_id ?? '');
    if (!complaintId) {
      return json({ error: 'Reclamação inválida.' }, 400, headers);
    }

    // 4. Carrega a reclamação e valida os DOIS consentimentos + o estado.
    const { data: complaint, error: compError } = await admin
      .from('complaints')
      .select('*')
      .eq('id', complaintId)
      .single();
    if (compError || !complaint) {
      return json({ error: 'Reclamação não encontrada.' }, 404, headers);
    }
    const c = complaint as unknown as ComplaintRow;

    // Idempotência (camada 1): já reembolsado → devolve o existente.
    if (c.devolucao_mp_refund_id) {
      return json({
        refund_id: c.devolucao_mp_refund_id,
        already_refunded: true,
        valor_centavos: c.devolucao_valor_centavos,
      }, 200, headers);
    }
    if (c.status !== 'resolvida' || c.devolucao_status !== 'pendente') {
      return json({ error: 'Não há devolução pendente nesta reclamação.' }, 400, headers);
    }
    if (!c.consentimento_comerciante || !c.consentimento_cliente) {
      return json({ error: 'A devolução exige o consentimento do comerciante e do cliente.' }, 400, headers);
    }
    if (c.devolucao_forma !== 'mp_estorno') {
      return json({ error: 'Esta devolução é por Pix — o comerciante executa e confirma no app.' }, 400, headers);
    }
    if (!c.devolucao_valor_centavos || c.devolucao_valor_centavos <= 0) {
      return json({ error: 'Valor de devolução inválido.' }, 400, headers);
    }

    // 5. Carrega o comércio e valida: dono ou admin.
    const { data: business, error: bizError } = await admin
      .from('businesses')
      .select('id, owner_id, nome, mp_access_token_vault_id')
      .eq('id', c.business_id)
      .single();
    if (bizError || !business) {
      return json({ error: 'Comércio não encontrado.' }, 404, headers);
    }
    const b = business as unknown as BusinessRow;
    const { data: profile } = await admin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();
    const isAdmin = (profile as { role?: string } | null)?.role === 'admin';
    if (b.owner_id !== user.id && !isAdmin) {
      return json({ error: 'Só o comerciante pode executar esta devolução.' }, 403, headers);
    }

    // 6. Carrega o pedido: precisa do mp_payment_id (pagamento aprovado).
    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('id, total_centavos, pagamento, mp_payment_id, mp_status')
      .eq('id', c.order_id)
      .single();
    if (orderError || !order) {
      return json({ error: 'Pedido não encontrado.' }, 404, headers);
    }
    const o = order as unknown as OrderRow;
    if (o.pagamento !== 'cartao_online' || !o.mp_payment_id) {
      return json({ error: 'Este pedido não tem pagamento no Mercado Pago para estornar.' }, 400, headers);
    }
    if (o.mp_status && o.mp_status !== 'approved') {
      return json({ error: 'O pagamento deste pedido não está aprovado — não há o que estornar.' }, 400, headers);
    }
    if (c.devolucao_valor_centavos > o.total_centavos) {
      return json({ error: 'O valor da devolução não pode ser maior que o total do pedido.' }, 400, headers);
    }
    if (!b.mp_access_token_vault_id) {
      return json({ error: 'Este comércio ainda não configurou o Mercado Pago.' }, 400, headers);
    }

    // 7. Lê o access token do comerciante do Vault (só a função vê).
    const { data: secret, error: secretError } = await admin
      .from('vault.decrypted_secrets')
      .select('decrypted_secret')
      .eq('id', b.mp_access_token_vault_id)
      .single();
    const accessToken = (secret as { decrypted_secret?: string } | null)?.decrypted_secret;
    if (secretError || !accessToken) {
      return json({ error: 'O Mercado Pago deste comércio ainda não foi ativado pelo administrador.' }, 400, headers);
    }

    // 8. Executa o reembolso PARCIAL no MP (só o valor do item).
    //    X-Idempotency-Key fixa por reclamação (camada 2 de idempotência).
    const valorReais = c.devolucao_valor_centavos / 100;
    const mpRes = await fetchWithRetry(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(o.mp_payment_id)}/refunds`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'X-Idempotency-Key': `mp-refund:${c.id}`,
        },
        body: JSON.stringify({ amount: valorReais }),
      },
    );
    if (!mpRes.ok) {
      const detail = await mpRes.text();
      console.error('Mercado Pago recusou o reembolso:', mpRes.status, detail.slice(0, 300));
      return json({ error: 'O Mercado Pago recusou o reembolso. Confira a configuração do comércio e tente de novo.' }, 502, headers);
    }
    const mpData = await mpRes.json() as { id?: number | string; status?: string; amount?: number };
    const refundId = mpData.id !== undefined && mpData.id !== null ? String(mpData.id) : null;
    const refundStatus = String(mpData.status ?? '');
    if (!refundId) {
      return json({ error: 'O Mercado Pago não devolveu o reembolso.' }, 502, headers);
    }
    if (refundStatus === 'rejected' || refundStatus === 'cancelled') {
      console.error('Mercado Pago rejeitou o reembolso:', refundStatus);
      return json({ error: 'O Mercado Pago rejeitou o reembolso.' }, 502, headers);
    }

    // 9. Registra o reembolso: reclamação + pedido + auditoria + notificação.
    //    A gravação é condicional (só quando ainda 'pendente'): se outra
    //    chamada concorrente já marcou, esta não sobrescreve — re-lê o
    //    registro e devolve o refund_id que ficou gravado.
    //    O pedido vai para 'reembolsado' quando ainda está 'em_disputa'
    //    (mesma regra da 015, no caminho Pix via confirm_refund_sent — os
    //    dois caminhos de execução da devolução têm a mesma semântica).
    const { data: updated } = await admin
      .from('complaints')
      .update({
        devolucao_status: 'executada',
        devolucao_executada_em: new Date().toISOString(),
        devolucao_mp_refund_id: refundId,
      })
      .eq('id', c.id)
      .eq('devolucao_status', 'pendente')
      .select('devolucao_mp_refund_id')
      .single();
    const storedRefundId = (updated as { devolucao_mp_refund_id?: string } | null)?.devolucao_mp_refund_id ?? refundId;

    // Pedido → 'reembolsado' (só se ainda estiver em disputa — mesma
    // condição da 015; se o pedido já tiver outro estado, a devolução
    // fica registrada só na reclamação, sem forçar a transição).
    await admin
      .from('orders')
      .update({ status: 'reembolsado' })
      .eq('id', c.order_id)
      .eq('status', 'em_disputa');

    await admin.from('complaint_events').insert({
      complaint_id: c.id,
      evento: 'devolucao_executada',
      ator: user.id,
      detalhe: `Devolução de ${c.devolucao_valor_centavos} centavos executada no Mercado Pago (reembolso ${storedRefundId}, status MP: ${refundStatus || 'desconhecido'}).`,
    });
    await admin.from('notifications').insert({
      user_id: c.customer_id,
      tipo: 'reembolso_consentimento',
      titulo: 'Devolução executada',
      mensagem: `O comerciante executou a devolução de R$ ${(c.devolucao_valor_centavos / 100).toFixed(2).replace('.', ',')} no Mercado Pago.`,
      order_id: c.order_id,
      business_id: c.business_id,
    });

    return json({
      refund_id: storedRefundId,
      valor_centavos: c.devolucao_valor_centavos,
      status_mp: refundStatus || null,
    }, 200, headers);
  } catch (err) {
    console.error('mp-refund falhou:', err);
    return json({ error: 'Não foi possível executar o reembolso.' }, 500, headers);
  }
});

function json(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

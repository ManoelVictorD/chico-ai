// Edge Function: mp-webhook
// Recebe as notificações do Mercado Pago (pagamento criado/atualizado) e
// confirma o pedido no Supabase.
//
// COMO FUNCIONA (multi-comerciante):
// Cada comerciante tem a SUA conta do Mercado Pago (access token + segredo
// do webhook próprios, guardados no Vault e referenciados no comércio).
// A notificação não diz de qual comerciante é — então o webhook valida a
// assinatura (x-signature, HMAC-SHA256) contra os segredos de todos os
// comércios com MP ativo até achar o dono do pagamento. Achou o dono,
// busca o pagamento na API do Mercado Pago com o access token dele, lê o
// external_reference (= id do pedido) e atualiza o pedido:
//   - pagamento aprovado → pedido 'confirmado' + mp_payment_id + mp_status
//   - outros status → só registra mp_payment_id + mp_status (o pedido
//     continua 'enviado'; o comerciante decide — cancelar ou aguardar).
// Idempotente: se o pedido já tem o mesmo mp_payment_id com status final,
// não reescreve nada. Notificação sem assinatura válida → 401.
//
// Segredos da função (supabase secrets set):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// (O segredo do webhook é POR COMERCIANTE, no Vault — não há segredo global.)
// Variáveis OPCIONAIS (só configure se o Manoel confirmar a faixa de IPs):
//   MP_WEBHOOK_IP_ALLOWLIST — lista de IPs/CIDRs separados por vírgula.
//   Sem ela, a allowlist NÃO bloqueia nada: o HMAC-SHA256 é a validação
//   de origem. O Mercado Pago NÃO publica faixa oficial de IPs dos
//   webhooks atuais (ver docs/seguranca.md) — NÃO invente uma faixa.
//
// Rate limiting em nível de aplicação (B8, migração 014): 120 notificações
// por minuto por IP remetente (tabela rate_limit_buckets via RPC
// check_rate_limit); excedeu → 429 com Retry-After (o MP reenvia).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const RATE_LIMIT = 120; // notificações por minuto, por IP remetente
const RATE_WINDOW_SECONDS = 60;

function clientIp(req: Request): string | null {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ?? null;
}

/** Allowlist de IP em nível de aplicação (opcional, por variável de
 *  ambiente). Sem a variável, NÃO bloqueia nada (o HMAC continua sendo a
 *  validação de origem). Com a variável, só os IPs/CIDRs listados passam.
 *  CIDR só para IPv4; IPv6 só por igualdade exata. Sem IP identificável
 *  e com allowlist configurada → 403. */
function ipAllowlistBlocked(req: Request, envName: string): boolean {
  const raw = (Deno.env.get(envName) ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (raw.length === 0) return false;
  const ip = clientIp(req);
  if (!ip) return true;
  return !raw.some((entry) => ipMatches(entry, ip));
}

function ipMatches(entry: string, ip: string): boolean {
  if (!entry.includes('/')) return entry === ip;
  const [base, bitsStr] = entry.split('/');
  const bits = Number(bitsStr);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const toInt = (s: string): number | null => {
    const parts = s.split('.');
    if (parts.length !== 4) return null;
    let n = 0;
    for (const p of parts) {
      const v = Number(p);
      if (!Number.isInteger(v) || v < 0 || v > 255) return null;
      n = (n << 8) + v;
    }
    return n >>> 0;
  };
  const baseInt = toInt(base);
  const ipInt = toInt(ip);
  if (baseInt === null || ipInt === null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (baseInt & mask) === (ipInt & mask);
}

/** Rate limiting em nível de aplicação (B8). Se o RPC falhar, permite e
 *  registra (fail-open documentado): o HMAC continua sendo o portão, e
 *  um webhook legítimo do MP não pode ser perdido por uma falha do
 *  limitador. Excedeu → 429 com Retry-After (o MP reenvia). */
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

interface BusinessMpRow {
  id: string;
  mp_access_token_vault_id: string | null;
  mp_webhook_secret_vault_id: string | null;
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 0. Allowlist de IP (só se MP_WEBHOOK_IP_ALLOWLIST estiver configurada)
    //    + rate limiting por IP remetente (antes do trabalho pesado — o
    //    loop de HMAC sobre todos os comércios é caro).
    if (ipAllowlistBlocked(req, 'MP_WEBHOOK_IP_ALLOWLIST')) {
      console.error('mp-webhook: IP fora da allowlist.');
      return new Response('Forbidden', { status: 403 });
    }
    const senderIp = clientIp(req) ?? 'desconhecido';
    const { allowed, retryAfter } = await checkRateLimit(admin, `webhook:mp:${senderIp}`);
    if (!allowed) {
      return new Response('Too Many Requests', {
        status: 429,
        headers: { 'Retry-After': String(retryAfter) },
      });
    }

    // 1. Identifica o pagamento na notificação (formato novo e antigo).
    const url = new URL(req.url);
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const data = (body.data ?? {}) as Record<string, unknown>;
    const paymentId = String(data.id ?? url.searchParams.get('id') ?? '');
    const type = String(body.type ?? url.searchParams.get('topic') ?? '');
    if (!paymentId || (type !== 'payment' && type !== 'merchant_order')) {
      // Notificação que não é de pagamento (ex.: teste de webhook do MP).
      return new Response('ok', { status: 200 });
    }

    // 2. Valida a assinatura contra os segredos de todos os comércios
    //    com MP ativo — o dono do pagamento é quem assina certo.
    const xSignature = req.headers.get('x-signature') ?? '';
    const xRequestId = req.headers.get('x-request-id') ?? '';
    const { data: businesses } = await admin
      .from('businesses')
      .select('id, mp_access_token_vault_id, mp_webhook_secret_vault_id')
      .eq('mp_ativo', true)
      .not('mp_access_token_vault_id', 'is', null)
      .not('mp_webhook_secret_vault_id', 'is', null);
    const candidates = (businesses ?? []) as BusinessMpRow[];

    const owner = await findSignatureOwner(admin, candidates, paymentId, xRequestId, xSignature);
    if (!owner) {
      console.error('mp-webhook: assinatura inválida ou comerciante não encontrado.');
      return new Response('Unauthorized', { status: 401 });
    }

    // 3. Lê o access token do dono e busca o pagamento na API do MP.
    const { data: tokenRow } = await admin
      .from('vault.decrypted_secrets')
      .select('decrypted_secret')
      .eq('id', owner.mp_access_token_vault_id)
      .single();
    const accessToken = (tokenRow as { decrypted_secret?: string } | null)?.decrypted_secret;
    if (!accessToken) {
      return new Response('ok', { status: 200 });
    }
    let payment: { status?: string; external_reference?: string } | null;
    try {
      payment = await fetchPayment(accessToken, paymentId, type);
    } catch (err) {
      // Falha TRANSITÓRIA ao buscar no Mercado Pago → 500 (o MP reenvia).
      console.error('mp-webhook: falha transitória no Mercado Pago:', err);
      return new Response('Erro transitório — tente de novo.', { status: 500 });
    }
    if (!payment) {
      return new Response('ok', { status: 200 });
    }
    const orderId = String(payment.external_reference ?? '');
    const mpStatus = String(payment.status ?? '');
    if (!orderId) {
      return new Response('ok', { status: 200 });
    }

    // 4. Atualiza o pedido (idempotente — não reescreve o mesmo pagamento).
    const { data: order } = await admin
      .from('orders')
      .select('id, status, mp_payment_id, mp_status')
      .eq('id', orderId)
      .single();
    if (!order) {
      return new Response('ok', { status: 200 });
    }
    const o = order as { id: string; status: string; mp_payment_id: string | null; mp_status: string | null };
    if (o.mp_payment_id === paymentId && o.mp_status === mpStatus) {
      return new Response('ok', { status: 200 });
    }
    const patch: Record<string, string> = {
      mp_payment_id: paymentId,
      mp_status: mpStatus,
    };
    if (mpStatus === 'approved' && o.status === 'enviado') {
      patch.status = 'confirmado';
    }
    await admin.from('orders').update(patch).eq('id', o.id);
    return new Response('ok', { status: 200 });
  } catch (err) {
    console.error('mp-webhook falhou:', err);
    return new Response('Erro transitório — tente de novo.', { status: 500 });
  }
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Busca o pagamento (ou o merchant_order) na API do Mercado Pago. */
async function fetchPayment(
  accessToken: string,
  paymentId: string,
  type: string,
): Promise<{ status?: string; external_reference?: string } | null> {
  const endpoint = type === 'merchant_order'
    ? `https://api.mercadopago.com/merchant_orders/${paymentId}`
    : `https://api.mercadopago.com/v1/payments/${paymentId}`;
  // Retry com backoff: 5xx/rede é transitório (throw → o chamador devolve
  // 500 e o Mercado Pago reenvia); 404 é permanente (null → 200, sem reenvio).
  let lastError: unknown = null;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.status === 404) return null;
      if (res.status >= 500 && i < 2) {
        await sleep(500 * 2 ** i);
        continue;
      }
      if (!res.ok) return null;
      const data = await res.json() as Record<string, unknown>;
      if (type === 'merchant_order') {
        const payments = (data.payments ?? []) as { status?: string; id?: number }[];
        const paid = payments.find((p) => p.status === 'approved') ?? payments[0];
        return {
          status: paid?.status,
          external_reference: String(data.external_reference ?? ''),
        };
      }
      return {
        status: String(data.status ?? ''),
        external_reference: String(data.external_reference ?? ''),
      };
    } catch (err) {
      lastError = err;
      if (i < 2) await sleep(500 * 2 ** i);
    }
  }
  throw lastError ?? new Error('Falha ao buscar o pagamento no Mercado Pago.');
}

/** Acha o comerciante cuja assinatura do webhook é válida.
 *  O manifesto do Mercado Pago: `id:{data.id};request-id:{x-request-id};ts:{ts};`
 *  HMAC-SHA256 com o segredo do webhook, em hexadecimal. */
async function findSignatureOwner(
  admin: SupabaseClient,
  candidates: BusinessMpRow[],
  paymentId: string,
  xRequestId: string,
  xSignature: string,
): Promise<BusinessMpRow | null> {
  const parts = Object.fromEntries(
    xSignature.split(',').map((p) => {
      const [k, ...rest] = p.split('=');
      return [k.trim(), rest.join('=').trim()];
    }),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return null;
  const manifest = `id:${paymentId};request-id:${xRequestId};ts:${ts};`;

  for (const b of candidates) {
    if (!b.mp_webhook_secret_vault_id) continue;
    const { data } = await admin
      .from('vault.decrypted_secrets')
      .select('decrypted_secret')
      .eq('id', b.mp_webhook_secret_vault_id)
      .single();
    const secret = (data as { decrypted_secret?: string } | null)?.decrypted_secret;
    if (!secret) continue;
    const digest = await hmacSha256Hex(secret, manifest);
    if (timingSafeEqual(digest, v1.toLowerCase())) return b;
  }
  return null;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Comparação em tempo constante (evita vazamento por timing). */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

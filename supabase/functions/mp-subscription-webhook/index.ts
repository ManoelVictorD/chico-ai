// Edge Function: mp-subscription-webhook
// Recebe as notificações do Mercado Pago sobre as assinaturas mensais
// (preapproval + pagamentos autorizados) e mantém o plano do comerciante
// atualizado — é o motor da cobrança AUTOMÁTICA.
//
// O QUE ACONTECE EM CADA EVENTO:
//  - subscription_preapproval autorizado → comerciante autorizou:
//    plano_status='ativo', plano_ate = +30 dias (vencimento).
//  - subscription_preapproval cancelado → plano_status='cancelado'.
//  - subscription_preapproval pausado → plano_status='inadimplente'
//    (suspenso até retomar — o place_order já bloqueia inadimplente).
//  - subscription_authorized_payment aprovado → pagamento mensal OK:
//    plano_status='ativo', plano_ate = +30 dias, registra o pagamento.
//  - subscription_authorized_payment recusado → plano_status='inadimplente'
//    (o acesso é suspenso AUTOMATICAMENTE até regularizar; o Mercado Pago
//    tenta cobrar de novo sozinho e, quando aprovar, o webhook reativa).
// Cada evento fica registrado em subscription_events (trilha de auditoria).
//
// SEGURANÇA:
// - A assinatura (x-signature, HMAC-SHA256) é validada com o segredo do
//   webhook da ARMADAINE (MP_WEBHOOK_SECRET) — sem assinatura válida, 401.
// - O access token é o da ARMADAINE (MP_ACCESS_TOKEN) — nunca no cliente.
// - Idempotente: o mesmo evento não reescreve o mesmo estado duas vezes.
// - Resiliência: falha TRANSITÓRIA no Mercado Pago devolve 500 (o MP
//   reenvia a notificação); falha PERMANENTE (assinatura inválida, dado
//   inválido, pagamento inexistente) devolve 200/401 sem reenvio.
// - Retry com backoff nas chamadas ao Mercado Pago.
//
// Segredos da função (supabase secrets set):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET
// Variável OPCIONAL (só configure se o Manoel confirmar a faixa de IPs):
//   MP_SUBSCRIPTION_WEBHOOK_IP_ALLOWLIST — IPs/CIDRs separados por vírgula.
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

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN')!;
    const mpWebhookSecret = Deno.env.get('MP_WEBHOOK_SECRET')!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 0. Allowlist de IP (só se MP_SUBSCRIPTION_WEBHOOK_IP_ALLOWLIST estiver
    //    configurada) + rate limiting por IP remetente (antes do HMAC).
    if (ipAllowlistBlocked(req, 'MP_SUBSCRIPTION_WEBHOOK_IP_ALLOWLIST')) {
      console.error('mp-subscription-webhook: IP fora da allowlist.');
      return new Response('Forbidden', { status: 403 });
    }
    const senderIp = clientIp(req) ?? 'desconhecido';
    const { allowed, retryAfter } = await checkRateLimit(admin, `webhook:sub:${senderIp}`);
    if (!allowed) {
      return new Response('Too Many Requests', {
        status: 429,
        headers: { 'Retry-After': String(retryAfter) },
      });
    }

    // 1. Identifica a notificação.
    const url = new URL(req.url);
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const data = (body.data ?? {}) as Record<string, unknown>;
    const resourceId = String(data.id ?? url.searchParams.get('id') ?? '');
    const type = String(body.type ?? url.searchParams.get('topic') ?? '');
    if (!resourceId || !['subscription_preapproval', 'subscription_authorized_payment', 'payment'].includes(type)) {
      // Notificação que não é de assinatura (ex.: teste de webhook do MP).
      return new Response('ok', { status: 200 });
    }

    // 2. Valida a assinatura (HMAC-SHA256 com o segredo da Armadaine).
    const xSignature = req.headers.get('x-signature') ?? '';
    const xRequestId = req.headers.get('x-request-id') ?? '';
    if (!mpWebhookSecret || !(await signatureValid(mpWebhookSecret, resourceId, xRequestId, xSignature))) {
      console.error('mp-subscription-webhook: assinatura inválida.');
      return new Response('Unauthorized', { status: 401 });
    }

    // 3. Busca o recurso no Mercado Pago (com retry; falha transitória → 500).
    let businessId = '';
    let mpPreapprovalId: string | null = null;
    let planoStatus: string | null = null;
    let planoAte: string | null = null;
    let ultimoPagamento: string | null = null;
    let proximaCobranca: string | null = null;
    let evento = type;

    try {
      if (type === 'subscription_preapproval') {
        const pre = await fetchJson<{ id?: string; status?: string; external_reference?: string; auto_recurring?: { next_payment_date?: string } }>(
          mpAccessToken,
          `https://api.mercadopago.com/preapproval/${resourceId}`,
        );
        if (!pre) return new Response('ok', { status: 200 });
        businessId = String(pre.external_reference ?? '');
        mpPreapprovalId = pre.id ?? resourceId;
        evento = `preapproval:${pre.status ?? 'desconhecido'}`;
        if (pre.status === 'authorized') {
          planoStatus = 'ativo';
          planoAte = plusDays(30);
          proximaCobranca = planoAte;
        } else if (pre.status === 'cancelled') {
          planoStatus = 'cancelado';
        } else if (pre.status === 'paused') {
          planoStatus = 'inadimplente';
        }
      } else if (type === 'subscription_authorized_payment') {
        const pay = await fetchJson<{ id?: number; status?: string; preapproval_id?: string; external_reference?: string }>(
          mpAccessToken,
          `https://api.mercadopago.com/authorized_payments/${resourceId}`,
        );
        if (!pay) return new Response('ok', { status: 200 });
        mpPreapprovalId = pay.preapproval_id ?? null;
        businessId = await businessIdFromPreapproval(admin, mpAccessToken, mpPreapprovalId) ?? String(pay.external_reference ?? '');
        evento = `authorized_payment:${pay.status ?? 'desconhecido'}`;
        if (pay.status === 'approved') {
          planoStatus = 'ativo';
          planoAte = plusDays(30);
          ultimoPagamento = new Date().toISOString();
          proximaCobranca = planoAte;
        } else if (pay.status === 'rejected' || pay.status === 'cancelled') {
          planoStatus = 'inadimplente';
        }
      } else {
        // payment (o pagamento por trás da assinatura) — fallback.
        const pay = await fetchJson<{ id?: number; status?: string; external_reference?: string; metadata?: { preapproval_id?: string } }>(
          mpAccessToken,
          `https://api.mercadopago.com/v1/payments/${resourceId}`,
        );
        if (!pay) return new Response('ok', { status: 200 });
        mpPreapprovalId = pay.metadata?.preapproval_id ?? null;
        businessId = String(pay.external_reference ?? '');
        evento = `payment:${pay.status ?? 'desconhecido'}`;
        if (pay.status === 'approved' && mpPreapprovalId) {
          planoStatus = 'ativo';
          planoAte = plusDays(30);
          ultimoPagamento = new Date().toISOString();
          proximaCobranca = planoAte;
        }
      }
    } catch (err) {
      // Falha TRANSITÓRIA ao buscar no Mercado Pago → 500 (o MP reenvia).
      console.error('mp-subscription-webhook: falha transitória no Mercado Pago:', err);
      return new Response('Erro transitório — tente de novo.', { status: 500 });
    }

    if (!businessId) {
      return new Response('ok', { status: 200 });
    }

    // 4. Atualiza o comércio (idempotente — não reescreve o mesmo estado).
    const { data: business } = await admin
      .from('businesses')
      .select('id, plano_status, plano_ate, mp_preapproval_id')
      .eq('id', businessId)
      .single();
    if (!business) {
      return new Response('ok', { status: 200 });
    }
    const b = business as { id: string; plano_status: string; plano_ate: string | null; mp_preapproval_id: string | null };
    const patch: Record<string, string | null> = {};
    if (mpPreapprovalId && b.mp_preapproval_id !== mpPreapprovalId) patch.mp_preapproval_id = mpPreapprovalId;
    if (planoStatus && b.plano_status !== planoStatus) patch.plano_status = planoStatus;
    if (planoAte && b.plano_ate !== planoAte) patch.plano_ate = planoAte;
    if (ultimoPagamento) patch.assinatura_ultimo_pagamento = ultimoPagamento;
    if (proximaCobranca) patch.assinatura_proxima_cobranca = proximaCobranca;
    if (Object.keys(patch).length > 0) {
      await admin.from('businesses').update(patch).eq('id', b.id);
    }

    // 5. Registra o evento (trilha de auditoria da cobrança).
    await admin.from('subscription_events').insert({
      business_id: businessId,
      tipo_evento: evento,
      mp_preapproval_id: mpPreapprovalId,
      mp_payment_id: type === 'subscription_authorized_payment' || type === 'payment' ? resourceId : null,
      status: planoStatus,
      detalhe: `Notificação ${type} ${resourceId}.`,
    });

    return new Response('ok', { status: 200 });
  } catch (err) {
    console.error('mp-subscription-webhook falhou:', err);
    return new Response('ok', { status: 200 });
  }
});

/** Busca um JSON no Mercado Pago; null quando não achou (404/permanente). */
async function fetchJson<T>(accessToken: string, url: string): Promise<T | null> {
  const res = await fetchWithRetry(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return await res.json() as T;
}

/** Acha o comércio pela assinatura (quando a notificação não traz o id). */
async function businessIdFromPreapproval(
  admin: SupabaseClient,
  accessToken: string,
  preapprovalId: string | null,
): Promise<string | null> {
  if (!preapprovalId) return null;
  const { data } = await admin
    .from('businesses')
    .select('id')
    .eq('mp_preapproval_id', preapprovalId)
    .single();
  if ((data as { id?: string } | null)?.id) return (data as { id: string }).id;
  const pre = await fetchJson<{ external_reference?: string }>(
    accessToken,
    `https://api.mercadopago.com/preapproval/${preapprovalId}`,
  );
  return pre?.external_reference ? String(pre.external_reference) : null;
}

function plusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Valida a assinatura do webhook (manifesto do Mercado Pago, HMAC-SHA256). */
async function signatureValid(secret: string, resourceId: string, xRequestId: string, xSignature: string): Promise<boolean> {
  const parts = Object.fromEntries(
    xSignature.split(',').map((p) => {
      const [k, ...rest] = p.split('=');
      return [k.trim(), rest.join('=').trim()];
    }),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;
  const manifest = `id:${resourceId};request-id:${xRequestId};ts:${ts};`;
  const digest = await hmacSha256Hex(secret, manifest);
  return timingSafeEqual(digest, v1.toLowerCase());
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

// Edge Function: create-mp-subscription
// Cria a assinatura mensal do comerciante no Mercado Pago (Assinaturas).
//
// O MODELO (decidido pelo Manoel, 06/12/2026): assinatura mensal de R$ 29,
// cobrança AUTOMÁTICA e recorrente. O comerciante autoriza UMA VEZ e o valor
// é debitado todo mês; se falhar, o acesso é suspenso automaticamente.
//
// COMO FUNCIONA (Mercado Pago Assinaturas — preapproval):
//  1. O plano (preapproval_plan, R$ 29/mês) é criado UMA VEZ (a primeira
//     assinatura cria e grava o id no app_config; as próximas reutilizam).
//  2. A assinatura (preapproval, status 'pending') é criada para o
//     comerciante, com external_reference = business_id.
//  3. A função devolve o init_point — o comerciante abre no Mercado Pago e
//     autoriza (cartão ou Pix Automático). Nenhum dado de cartão toca o app.
//  4. O webhook mp-subscription-webhook recebe a autorização e os pagamentos
//     mensais e atualiza plano_status/plano_ate (ativo / inadimplente /
//     cancelado). Se o pagamento falhar, o place_order já bloqueia o comércio.
//
// SEGURANÇA:
// - Só o DONO do comércio (ou admin) pode criar a assinatura dele.
// - O access token do Mercado Pago é o da ARMADAINE (quem recebe a
//   assinatura é o Manoel) — vive em segredo da função (MP_ACCESS_TOKEN),
//   NUNCA no cliente e nunca logado.
// - O valor (R$ 29) vem do app_config (monetizacao.valor_mensal_centavos),
//   nunca do cliente.
// - Idempotente: se o comércio já tem assinatura ativa, devolve a mesma.
// - Retry com backoff nas chamadas ao Mercado Pago (resiliência).
// - CORS restrito à origem do app (não '*').
//
// Segredos da função (supabase secrets set):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MP_ACCESS_TOKEN

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const APP_ORIGINS = [
  'https://manoelvictord.github.io',
  'http://localhost:5173',
];

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = APP_ORIGINS.includes(origin) ? origin : APP_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

interface BusinessRow {
  id: string;
  owner_id: string;
  nome: string;
  plano_status: string;
  mp_preapproval_id: string | null;
}

interface Monetizacao {
  tipo?: string;
  valor_mensal_centavos?: number;
  mp_preapproval_plan_id?: string | null;
}

/** fetch com retry e backoff exponencial (falha transitória não derruba). */
async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  let lastError: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, init);
      // 5xx do Mercado Pago é transitório — tenta de novo.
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
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers });
  }
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN')!;
    if (!mpAccessToken) {
      return json({ error: 'A cobrança por assinatura ainda não foi ativada.' }, 400, headers);
    }
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Autentica o chamador.
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) {
      return json({ error: 'Não autenticado.' }, 401, headers);
    }

    const body = await req.json().catch(() => ({}));
    const businessId = String(body.business_id ?? '');
    const origin = String(body.origin ?? '').replace(/\/$/, '');
    if (!businessId || !origin) {
      return json({ error: 'Comércio ou origem inválidos.' }, 400, headers);
    }

    // 2. Carrega o comércio e valida: dono ou admin.
    const { data: business, error: bizError } = await admin
      .from('businesses')
      .select('id, owner_id, nome, plano_status, mp_preference_id, mp_preapproval_id')
      .eq('id', businessId)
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
      return json({ error: 'Este comércio não é seu.' }, 403, headers);
    }

    // Idempotência: assinatura ativa já existe → devolve a mesma.
    if (b.mp_preapproval_id && b.plano_status === 'ativo') {
      return json({ preapproval_id: b.mp_preapproval_id, already_active: true }, 200, headers);
    }

    // 3. O valor e o plano vêm do app_config (nunca do cliente).
    const { data: cfg } = await admin
      .from('app_config')
      .select('value')
      .eq('key', 'monetizacao')
      .single();
    const monetizacao = ((cfg as { value?: Monetizacao } | null)?.value ?? {}) as Monetizacao;
    if (monetizacao.tipo !== 'assinatura_mensal') {
      return json({ error: 'A assinatura mensal não está ativa.' }, 400, headers);
    }
    const valorCentavos = monetizacao.valor_mensal_centavos ?? 2900;
    const valorReais = valorCentavos / 100;

    // 4. O plano (preapproval_plan) é criado uma vez e reutilizado.
    let planId = monetizacao.mp_preapproval_plan_id ?? null;
    if (!planId) {
      const planRes = await fetchWithRetry('https://api.mercadopago.com/preapproval_plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${mpAccessToken}`,
        },
        body: JSON.stringify({
          reason: 'Chico Aí — Assinatura mensal do comerciante',
          back_url: `${origin}/#/assinatura`,
          auto_recurring: {
            frequency: 1,
            frequency_type: 'months',
            transaction_amount: valorReais,
            currency_id: 'BRL',
          },
        }),
      });
      if (!planRes.ok) {
        const detail = await planRes.text();
        console.error('Mercado Pago recusou o plano de assinatura:', planRes.status, detail.slice(0, 300));
        return json({ error: 'Não foi possível criar o plano de assinatura. Tente de novo.' }, 502, headers);
      }
      const planData = await planRes.json() as { id?: string };
      if (!planData.id) {
        return json({ error: 'O Mercado Pago não devolveu o plano de assinatura.' }, 502, headers);
      }
      planId = planData.id;
      // Grava o plano no app_config (a próxima assinatura reutiliza).
      await admin
        .from('app_config')
        .update({ value: { ...monetizacao, mp_preapproval_plan_id: planId } })
        .eq('key', 'monetizacao');
    }

    // 5. Cria a assinatura (pending) — o comerciante autoriza no init_point.
    const preRes = await fetchWithRetry('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mpAccessToken}`,
      },
      body: JSON.stringify({
        preapproval_plan_id: planId,
        payer_email: user.email ?? undefined,
        external_reference: b.id,
        back_url: `${origin}/#/assinatura?status=autorizado`,
        status: 'pending',
      }),
    });
    if (!preRes.ok) {
      const detail = await preRes.text();
      console.error('Mercado Pago recusou a assinatura:', preRes.status, detail.slice(0, 300));
      return json({ error: 'O Mercado Pago recusou a assinatura. Tente de novo.' }, 502, headers);
    }
    const preData = await preRes.json() as { id?: string; init_point?: string; status?: string };
    if (!preData.id || !preData.init_point) {
      return json({ error: 'O Mercado Pago não devolveu o link de autorização.' }, 502, headers);
    }

    // 6. Grava a assinatura no comércio (o status vira 'ativo' no webhook,
    //    quando o comerciante autorizar — o trial continua até lá).
    await admin
      .from('businesses')
      .update({ mp_preapproval_id: preData.id })
      .eq('id', b.id);

    return json({ init_point: preData.init_point, preapproval_id: preData.id }, 200, headers);
  } catch (err) {
    console.error('create-mp-subscription falhou:', err);
    return json({ error: 'Não foi possível criar a assinatura.' }, 500, headers);
  }
});

function json(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

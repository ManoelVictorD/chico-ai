// Edge Function: send-push
// Envia a notificação Web Push (gratuita) para os aparelhos de um usuário
// quando um evento acontece (novo pedido, mudança de status, mensagem,
// reclamação, resolução). O push chega mesmo com o app fechado (Android e
// desktop; iOS só no PWA instalado, a partir do iOS 16.4).
//
// COMO DISPARAR (passo do navegador — Database Webhook no painel):
//   1. No Supabase Dashboard → Database → Webhooks, criar um webhook
//      na tabela public.notifications, evento INSERT, método POST, URL:
//      https://<ref>.supabase.co/functions/v1/send-push
//      com o header Authorization: Bearer <service_role key>.
//   2. O webhook envia o registro inserido (payload { record: {...} }).
//   3. Esta função lê as assinaturas de push do usuário (tabela
//      push_subscriptions, migração 016) e envia para cada aparelho.
//   Assinatura expirada (404/410 do serviço de push) é APAGADA do banco —
//   sem acumular lixo.
//
// SEGURANÇA:
// - Só o service_role pode chamar (o header Authorization precisa trazer a
//   service_role key — sem ela, 401). O webhook do banco é configurado com
//   essa chave no painel; nenhum cliente chama esta função.
// - O conteúdo da notificação vem da LINHA do banco (notifications), nunca
//   do corpo da requisição — o chamador só indica qual notificação enviar.
// - As chaves VAPID vivem em segredos da função (nunca no código):
//     SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY,
//     VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex.: mailto:contato@armadaine.online)
//   A chave privada VAPID foi gerada junto com a pública que está no app
//   (src/lib/push.ts) — ver ~/workspace/chico-ai-vapid-privado.md (apagar
//   depois de configurar os segredos).
// - CORS restrito à origem do app (não '*') — mesmo padrão das outras funções.
//
// DEPLOY: é do agente do navegador (precisa da service_role key + access
// token — `supabase functions deploy send-push` + `supabase secrets set`).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'https://esm.sh/web-push@3.6.7?target=deno';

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

function jsonResponse(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { erro: 'Método não permitido.' });
  }

  // Só o service_role chama (o Database Webhook envia a service_role key).
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const auth = req.headers.get('Authorization') ?? '';
  if (!serviceRoleKey || auth !== `Bearer ${serviceRoleKey}`) {
    return jsonResponse(req, 401, { erro: 'Não autorizado.' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contato@armadaine.online';
  if (!supabaseUrl || !vapidPublic || !vapidPrivate) {
    return jsonResponse(req, 500, { erro: 'Segredos de push não configurados (VAPID).' });
  }
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  // O webhook do banco envia { record: { id, user_id, titulo, mensagem, order_id } }.
  // Aceita também { notification_id } (busca a linha) ou o registro direto.
  let payload: Record<string, unknown> = {};
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(req, 400, { erro: 'Corpo inválido (esperado JSON).' });
  }
  const record = (payload.record as Record<string, unknown> | undefined) ?? payload;

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  let titulo = record.titulo as string | undefined;
  let mensagem = record.mensagem as string | undefined;
  let userId = record.user_id as string | undefined;
  const orderId = (record.order_id as string | undefined) ?? null;

  // Se veio só o id, busca a notificação no banco (a fonte é o banco).
  if ((!titulo || !mensagem || !userId) && typeof record.id === 'number') {
    const { data, error } = await supabase
      .from('notifications')
      .select('user_id, titulo, mensagem, order_id')
      .eq('id', record.id)
      .maybeSingle();
    if (error || !data) {
      return jsonResponse(req, 404, { erro: 'Notificação não encontrada.' });
    }
    titulo = data.titulo as string;
    mensagem = data.mensagem as string;
    userId = data.user_id as string;
  }
  if (!titulo || !mensagem || !userId) {
    return jsonResponse(req, 400, { erro: 'Notificação sem título, mensagem ou destinatário.' });
  }

  const { data: subs, error: subsError } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId);
  if (subsError) {
    return jsonResponse(req, 500, { erro: 'Falha ao listar as assinaturas de push.' });
  }
  if (!subs || subs.length === 0) {
    return jsonResponse(req, 200, { enviado: 0, motivo: 'Usuário sem aparelho com push ativo.' });
  }

  const corpo = JSON.stringify({ titulo, mensagem, order_id: orderId });
  let enviados = 0;
  let expirados = 0;
  const falhas: string[] = [];
  for (const sub of subs as { id: string; endpoint: string; p256dh: string; auth: string }[]) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        corpo,
      );
      enviados += 1;
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        // Assinatura expirada (aparelho desinstalou o app ou revogou) —
        // apaga do banco para não tentar de novo.
        await supabase.from('push_subscriptions').delete().eq('id', sub.id);
        expirados += 1;
      } else {
        falhas.push(`${sub.id.slice(0, 8)}: ${(err as Error).message}`);
      }
    }
  }
  return jsonResponse(req, 200, { enviado: enviados, expirados, falhas });
});

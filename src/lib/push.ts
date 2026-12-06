// Web Push (gratuito) — notificações do Chico Aí no aparelho, mesmo com o
// app fechado (Android e desktop; iOS só no PWA instalado, a partir do
// iOS 16.4). Push NATIVO (APNs) exige conta Apple Developer PAGA e NÃO
// está implementado — o que existe aqui é o Web Push padrão.
//
// COMO FUNCIONA: o navegador gera uma assinatura (endpoint + chaves
// p256dh/auth) e o app grava no banco (tabela push_subscriptions — uma
// linha por aparelho). A Edge Function send-push lê as assinaturas e envia
// a notificação via Web Push (VAPID) quando um evento acontece. O usuário
// desliga quando quiser (a assinatura é apagada — sem assinatura, sem push).
//
// SEGURANÇA: a chave pública VAPID é pública por desenho (vai no código).
// A chave PRIVADA correspondente vive SÓ como segredo da Edge Function
// (VAPID_PRIVATE_KEY) — nunca no código, nunca no cliente.

import { repo } from '../api/directory';

/** Chave pública VAPID do Chico Aí (gerada 2026-12-06, par da privada que
 *  vive como segredo VAPID_PRIVATE_KEY na Edge Function send-push). */
export const VAPID_PUBLIC_KEY =
  'BIpuGIRWMrinGMrmK9GT75MVIa_TIou-5M3yNxMdGgqi_C2Nr0oz1oCtm7qdCCLz2s7d_O1wyvapx1OKrJXAwy8';

/** Este navegador/aparelho suporta Web Push? */
export function pushSuportado(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** Estado atual da permissão de notificações neste aparelho. */
export function permissaoPush(): NotificationPermission | 'indisponivel' {
  if (!pushSuportado()) return 'indisponivel';
  return Notification.permission;
}

function urlBase64ParaUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const base64Normal = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64Normal);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * Ativa o push neste aparelho: pede a permissão, cria a assinatura e grava
 * no banco. Chamar SÓ a partir de um toque do usuário (o navegador exige
 * gesto para pedir a permissão).
 * Retorna 'ativado' | 'negado' | 'indisponivel'.
 */
export async function ativarPush(): Promise<'ativado' | 'negado' | 'indisponivel'> {
  if (!pushSuportado()) return 'indisponivel';
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') return 'negado';
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ParaUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  const key = (name: 'p256dh' | 'auth') => {
    const k = subscription?.getKey(name);
    if (!k) throw new Error('Não foi possível ler a chave da assinatura de push.');
    let bin = '';
    for (const b of new Uint8Array(k)) bin += String.fromCharCode(b);
    return window.btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  await repo().savePushSubscription({
    endpoint: subscription.endpoint,
    p256dh: key('p256dh'),
    auth: key('auth'),
    userAgent: navigator.userAgent,
  });
  return 'ativado';
}

/** Desliga o push neste aparelho (apaga a assinatura do navegador e do banco). */
export async function desativarPush(): Promise<void> {
  if (!pushSuportado()) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    await repo().removePushSubscription(endpoint);
  }
}

/** Já existe uma assinatura de push ativa neste aparelho? */
export async function assinaturaPushAtiva(): Promise<boolean> {
  if (!pushSuportado()) return false;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return subscription !== null;
  } catch {
    return false;
  }
}

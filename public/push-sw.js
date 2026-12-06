// Handler de Web Push do Chico Aí — importado pelo service worker gerado
// pelo vite-plugin-pwa (workbox.importScripts, ver vite.config.ts).
// Mostra a notificação quando um push chega (o app pode estar fechado) e
// abre a tela de pedidos ao tocar nela.
//
// O payload vem da Edge Function send-push: { titulo, mensagem, order_id }.
// Sem payload (ou ilegível), mostra um aviso genérico — nunca falha
// silenciosamente por causa do conteúdo.

/* eslint-disable no-restricted-globals */

self.addEventListener('push', (event) => {
  let titulo = 'Chico Aí';
  let mensagem = 'Você tem uma novidade no Chico Aí.';
  let orderId = null;
  try {
    const data = event.data ? event.data.json() : null;
    if (data) {
      if (typeof data.titulo === 'string' && data.titulo) titulo = data.titulo;
      if (typeof data.mensagem === 'string' && data.mensagem) mensagem = data.mensagem;
      if (typeof data.order_id === 'string' && data.order_id) orderId = data.order_id;
    }
  } catch {
    // Payload ilegível — usa o aviso genérico.
  }
  const options = {
    body: mensagem,
    icon: '/chico-ai/icons/icon-192.png',
    badge: '/chico-ai/icons/icon-192.png',
    tag: orderId ? `pedido-${orderId}` : 'chico-ai',
    data: { orderId, url: '/chico-ai/#/pedidos' },
  };
  event.waitUntil(self.registration.showNotification(titulo, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/chico-ai/#/pedidos';
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.navigate(url);
            return client.focus();
          }
        }
        if (self.clients.openWindow) return self.clients.openWindow(url);
        return undefined;
      }),
  );
});

// Contatos: WhatsApp (canal universal da cidade), ligação e mapa.
// Nada aqui chama API externa: são links wa.me / tel: / Google Maps.

import type { Business } from './types';

/** "+55 38 99875-0466" -> "5538998750466" (só dígitos, com DDI). */
export function digitsOnly(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const d = phone.replace(/\D/g, '');
  return d || null;
}

/** "+55 38 99875-0466" -> "(38) 99875-0466" para exibição. */
export function formatPhone(phone: string | null | undefined): string | null {
  const d = digitsOnly(phone);
  if (!d) return null;
  if (d.length === 13 && d.startsWith('55')) {
    // +55 (38) 99875-0466
    return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  }
  if (d.length === 12 && d.startsWith('55')) {
    return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  }
  return phone ?? null;
}

/** Link wa.me com mensagem pronta — a ação principal do app (U4). */
export function waLink(whatsapp: string | null | undefined, businessName: string): string | null {
  const d = digitsOnly(whatsapp);
  if (!d) return null;
  const msg = `Olá! Vi o ${businessName} no Chico Aí e queria falar com vocês.`;
  return `https://wa.me/${d}?text=${encodeURIComponent(msg)}`;
}

/** Link wa.me sobre um pedido específico — "Falar com o comerciante" no
 *  detalhe do pedido (comunicação cliente ↔ comerciante, decisão do Manoel
 *  ~14:49). A mensagem já referencia o pedido, para o comerciante saber do
 *  que se trata. É um link — gratuito, sem infra de chat para manter. */
export function waLinkPedido(
  whatsapp: string | null | undefined,
  businessName: string,
  orderId: string,
): string | null {
  const d = digitsOnly(whatsapp);
  if (!d) return null;
  const msg = `Olá! Sobre o meu pedido ${orderId} no Chico Aí (${businessName}) — queria falar com vocês.`;
  return `https://wa.me/${d}?text=${encodeURIComponent(msg)}`;
}

/** Link tel: direto (U5). */
export function telLink(phone: string | null | undefined): string | null {
  const d = digitsOnly(phone);
  if (!d) return null;
  return `tel:+${d}`;
}

/** Link para o Google Maps (U7). Prefere o place_id (mais preciso); sem ele,
 *  usa busca por nome + endereço + cidade. Não embute mapa (economiza dados). */
export function mapsLink(b: Business): string {
  if (b.place_id) {
    return `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(b.place_id)}`;
  }
  const q = [b.nome, b.endereco ?? '', 'Francisco Dumont', 'MG'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

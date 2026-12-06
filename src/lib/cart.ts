// Carrinho do marketplace — estado puro, sem dependência de React.
// Um carrinho por vez, de UM comércio (como no iFood): adicionar de outro
// comércio troca o carrinho (o App avisa). Os preços aqui são só para
// EXIBIÇÃO: o total do pedido é sempre recalculado pelo repositório a
// partir dos preços do banco (nunca se confia no carrinho do cliente).

import type { CartItem, Product } from './types';

export interface CartState {
  businessId: string | null;
  businessName: string | null;
  items: CartItem[];
}

export const EMPTY_CART: CartState = { businessId: null, businessName: null, items: [] };

export function cartCount(cart: CartState): number {
  return cart.items.reduce((s, i) => s + i.quantidade, 0);
}

export function cartSubtotalCentavos(cart: CartState): number {
  return cart.items.reduce((s, i) => s + i.preco_centavos * i.quantidade, 0);
}

export function qtyInCart(cart: CartState, productId: string): number {
  return cart.items.find((i) => i.product_id === productId)?.quantidade ?? 0;
}

/** Adiciona 1 unidade. Se o carrinho for de outro comércio, troca o carrinho. */
export function addToCart(
  cart: CartState,
  product: Product,
  businessName: string,
): { cart: CartState; replaced: boolean } {
  const replaced = cart.businessId !== null && cart.businessId !== product.business_id;
  const base: CartState = replaced
    ? { businessId: product.business_id, businessName, items: [] }
    : { ...cart, businessId: product.business_id, businessName };
  const existing = base.items.find((i) => i.product_id === product.id);
  const items = existing
    ? base.items.map((i) =>
        i.product_id === product.id
          ? { ...i, quantidade: Math.min(99, i.quantidade + 1) }
          : i,
      )
    : [
        ...base.items,
        {
          product_id: product.id,
          business_id: product.business_id,
          nome: product.nome,
          preco_centavos: product.preco_centavos,
          quantidade: 1,
        },
      ];
  return { cart: { ...base, items }, replaced };
}

/** Define a quantidade (0 remove o item). */
export function setCartQty(cart: CartState, productId: string, qty: number): CartState {
  const q = Math.max(0, Math.min(99, Math.floor(qty)));
  const items =
    q === 0
      ? cart.items.filter((i) => i.product_id !== productId)
      : cart.items.map((i) => (i.product_id === productId ? { ...i, quantidade: q } : i));
  return items.length === 0 ? EMPTY_CART : { ...cart, items };
}

export function removeFromCart(cart: CartState, productId: string): CartState {
  return setCartQty(cart, productId, 0);
}

/** Serializa para localStorage (o carrinho sobrevive a fechar o app). */
export function serializeCart(cart: CartState): string {
  return JSON.stringify(cart);
}

export function parseCart(raw: string | null): CartState {
  if (!raw) return EMPTY_CART;
  try {
    const parsed = JSON.parse(raw) as CartState;
    if (!parsed || !Array.isArray(parsed.items)) return EMPTY_CART;
    return {
      businessId: typeof parsed.businessId === 'string' ? parsed.businessId : null,
      businessName: typeof parsed.businessName === 'string' ? parsed.businessName : null,
      items: parsed.items.filter(
        (i) =>
          i &&
          typeof i.product_id === 'string' &&
          typeof i.quantidade === 'number' &&
          i.quantidade > 0,
      ),
    };
  } catch {
    return EMPTY_CART;
  }
}

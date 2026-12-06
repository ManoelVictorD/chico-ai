import { describe, expect, it } from 'vitest';
import {
  addToCart,
  cartCount,
  cartSubtotalCentavos,
  EMPTY_CART,
  parseCart,
  qtyInCart,
  removeFromCart,
  setCartQty,
} from '../src/lib/cart';
import type { Product } from '../src/lib/types';

function product(over: Partial<Product>): Product {
  return {
    id: 'PR-1',
    business_id: 'FD-001',
    nome: 'Pão francês (kg)',
    descricao: null,
    preco_centavos: 1250,
    foto_url: null,
    disponivel: true,
    criado_em: '2026-12-06T00:00:00.000Z',
    atualizado_em: '2026-12-06T00:00:00.000Z',
    ...over,
  };
}

describe('carrinho', () => {
  it('adiciona, soma quantidade e calcula subtotal', () => {
    const p = product({});
    let cart = addToCart(EMPTY_CART, p, 'Padaria São Miguel').cart;
    expect(cartCount(cart)).toBe(1);
    expect(qtyInCart(cart, 'PR-1')).toBe(1);
    cart = addToCart(cart, p, 'Padaria São Miguel').cart;
    expect(cartCount(cart)).toBe(2);
    expect(cartSubtotalCentavos(cart)).toBe(2500);
  });

  it('troca o carrinho ao adicionar de outro comércio', () => {
    const p1 = product({});
    const p2 = product({ id: 'PR-2', business_id: 'FD-002', nome: 'Pizza', preco_centavos: 4500 });
    const first = addToCart(EMPTY_CART, p1, 'Padaria');
    expect(first.replaced).toBe(false);
    const second = addToCart(first.cart, p2, 'Pizzaria');
    expect(second.replaced).toBe(true);
    expect(second.cart.items).toHaveLength(1);
    expect(second.cart.items[0].product_id).toBe('PR-2');
  });

  it('quantidade 0 remove o item e esvazia o carrinho', () => {
    const p = product({});
    let cart = addToCart(EMPTY_CART, p, 'Padaria').cart;
    cart = setCartQty(cart, 'PR-1', 0);
    expect(cart).toEqual(EMPTY_CART);
    cart = addToCart(EMPTY_CART, p, 'Padaria').cart;
    cart = removeFromCart(cart, 'PR-1');
    expect(cart).toEqual(EMPTY_CART);
  });

  it('limita a quantidade a 99 e serializa/deserializa', () => {
    const p = product({});
    let cart = addToCart(EMPTY_CART, p, 'Padaria').cart;
    cart = setCartQty(cart, 'PR-1', 500);
    expect(qtyInCart(cart, 'PR-1')).toBe(99);
    const raw = JSON.stringify(cart);
    expect(parseCart(raw)).toEqual(cart);
    expect(parseCart(null)).toEqual(EMPTY_CART);
    expect(parseCart('lixo')).toEqual(EMPTY_CART);
  });
});

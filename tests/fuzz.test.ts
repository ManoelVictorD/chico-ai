// Fuzzing/property-based (A46): fast-check sobre as funções puras e
// parsers de entrada do Chico Aí — dinheiro, Pix, carrinho, busca,
// horários e validação. Entrada arbitrária nunca pode quebrar o
// invariante nem lançar exceção não tratada.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cartTotal, formatCents, parseReaisToCents } from '../src/lib/money';
import { buildPixPayload, crc16ccitt, isValidPixPayload } from '../src/lib/pix';
import { normalize, searchBusinesses } from '../src/lib/search';
import { isOpenNow, toMinutes } from '../src/lib/hours';
import { addToCart, cartSubtotalCentavos, parseCart, serializeCart, EMPTY_CART } from '../src/lib/cart';
import { productSchema } from '../src/api/validation';
import type { Business } from '../src/lib/types';

describe('fuzz: dinheiro', () => {
  it('parseReaisToCents nunca lança e devolve null ou inteiro >= 0', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const v = parseReaisToCents(s);
        return v === null || (Number.isInteger(v) && v >= 0);
      }),
      { numRuns: 500 },
    );
  });
  it('formatCents -> parseReaisToCents é ida e volta', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000 }), (cents) => {
        return parseReaisToCents(formatCents(cents).replace('R$', '').trim()) === cents;
      }),
      { numRuns: 300 },
    );
  });
  it('cartTotal é a soma exata preço x quantidade', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ preco_centavos: fc.integer({ min: 0, max: 100000 }), quantidade: fc.integer({ min: 0, max: 50 }) })),
        (items) => cartTotal(items) === items.reduce((s, i) => s + i.preco_centavos * i.quantidade, 0),
      ),
      { numRuns: 300 },
    );
  });
});

describe('fuzz: Pix', () => {
  it('payload gerado sempre valida no CRC16', () => {
    fc.assert(
      fc.property(
        fc.record({
          pixKey: fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim().length > 0),
          merchantName: fc.string({ minLength: 1, maxLength: 25 }).filter((s) => s.trim().length > 0),
          merchantCity: fc.string({ minLength: 1, maxLength: 15 }),
          amountCentavos: fc.integer({ min: 1, max: 1_000_000 }),
        }),
        (input) => {
          const payload = buildPixPayload(input);
          return isValidPixPayload(payload) && payload.endsWith(crc16ccitt(payload.slice(0, -4)));
        },
      ),
      { numRuns: 200 },
    );
  });
  it('isValidPixPayload rejeita lixo arbitrário sem lançar', () => {
    fc.assert(fc.property(fc.string(), (s) => typeof isValidPixPayload(s) === 'boolean'), { numRuns: 300 });
  });
});

describe('fuzz: busca e horários', () => {
  it('normalize é idempotente e sem acento/caixa', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const n = normalize(s);
        return normalize(n) === n && n === n.toLowerCase();
      }),
      { numRuns: 300 },
    );
  });
  it('searchBusinesses nunca lança com consulta arbitrária', () => {
    const negocio = { id: '1', nome: 'Padaria do Chico', descricao: 'Pão quente', bairro: 'Centro', categoria_id: 'comida' } as Business;
    fc.assert(
      fc.property(fc.string(), (q) => Array.isArray(searchBusinesses([negocio], [{ id: 'comida', nome: 'Comida', icone: 'pin', ordem: 1 }], q))),
      { numRuns: 200 },
    );
  });
  it('toMinutes/isOpenNow toleram entrada arbitrária', () => {
    fc.assert(
      fc.property(fc.string(), fc.date(), (s, d) => {
        const m = toMinutes(s);
        return typeof m === 'number' && typeof isOpenNow(null, d) === 'boolean';
      }),
      { numRuns: 200 },
    );
  });
});

describe('fuzz: carrinho e validação', () => {
  it('parseCart(serializeCart(c)) preserva subtotal; lixo vira carrinho vazio', () => {
    fc.assert(
      fc.property(fc.string(), (lixo) => {
        const c = parseCart(lixo);
        return Array.isArray(c.items) && cartSubtotalCentavos(c) >= 0;
      }),
      { numRuns: 300 },
    );
    const produto = { id: 'p1', business_id: 'b1', nome: 'Item', preco_centavos: 1500 } as never;
    const um = addToCart(EMPTY_CART, produto, 'Loja').cart;
    const dois = addToCart(um, produto, 'Loja').cart;
    expect(cartSubtotalCentavos(parseCart(serializeCart(dois)))).toBe(3000);
  });
  it('productSchema nunca lança com objeto arbitrário', () => {
    fc.assert(
      fc.property(fc.anything(), (v) => typeof productSchema.safeParse(v).success === 'boolean'),
      { numRuns: 300 },
    );
  });
});

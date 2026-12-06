import { describe, expect, it } from 'vitest';
import { cartTotal, formatCents, parseReaisToCents } from '../src/lib/money';

describe('parseReaisToCents', () => {
  it('aceita vírgula, ponto e prefixo R$', () => {
    expect(parseReaisToCents('12,50')).toBe(1250);
    expect(parseReaisToCents('12.50')).toBe(1250);
    expect(parseReaisToCents('R$ 12,50')).toBe(1250);
    expect(parseReaisToCents('0')).toBe(0);
    expect(parseReaisToCents('1.234,56')).toBe(123456);
    expect(parseReaisToCents('1.234')).toBe(123400); // ponto com 3 casas = milhar
    expect(parseReaisToCents('12.5')).toBe(1250);
  });

  it('rejeita valores inválidos', () => {
    expect(parseReaisToCents('')).toBeNull();
    expect(parseReaisToCents('abc')).toBeNull();
    expect(parseReaisToCents('-5')).toBeNull();
    expect(parseReaisToCents('12,345')).toBeNull();
    expect(parseReaisToCents('12,5x')).toBeNull();
  });
});

describe('formatCents', () => {
  it('formata em pt-BR', () => {
    expect(formatCents(1250)).toBe('R$ 12,50');
    expect(formatCents(0)).toBe('R$ 0,00');
  });
});

describe('cartTotal', () => {
  it('soma em centavos inteiros (nunca float)', () => {
    expect(cartTotal([{ preco_centavos: 1050, quantidade: 2 }, { preco_centavos: 299, quantidade: 3 }])).toBe(2997);
    expect(cartTotal([])).toBe(0);
  });
});

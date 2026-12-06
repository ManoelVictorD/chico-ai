import { describe, expect, it } from 'vitest';
import { buildPixPayload, crc16ccitt, isValidPixPayload } from '../src/lib/pix';

describe('crc16ccitt', () => {
  it('calcula o CRC16-CCITT conhecido (vetor de teste do EMV)', () => {
    // Vetor clássico: "123456789" -> 0x29B1
    expect(crc16ccitt('123456789')).toBe('29B1');
  });
});

describe('buildPixPayload', () => {
  it('gera um payload válido com valor e CRC correto', () => {
    const payload = buildPixPayload({
      pixKey: '11941321467',
      merchantName: 'Padaria São Miguel',
      merchantCity: 'Francisco Dumont',
      amountCentavos: 4590,
      txid: 'CHICOAI123',
    });
    expect(isValidPixPayload(payload)).toBe(true);
    expect(payload).toContain('br.gov.bcb.pix');
    expect(payload).toContain('11941321467');
    expect(payload).toContain('45.90');
    expect(payload).toContain('Padaria São Miguel');
    // Cidade truncada a 15 caracteres
    expect(payload).toContain('Francisco Dumon');
  });

  it('gera payload sem valor quando não informado', () => {
    const payload = buildPixPayload({
      pixKey: 'loja@email.com',
      merchantName: 'Mercadinho S&S',
      merchantCity: 'Francisco Dumont',
    });
    expect(isValidPixPayload(payload)).toBe(true);
    expect(payload).not.toContain('54');
  });

  it('trunca nome a 25 caracteres e rejeita chave vazia', () => {
    const payload = buildPixPayload({
      pixKey: 'chave-aleatoria-123',
      merchantName: 'Nome Muito Longo Do Comércio Que Passa De 25 Caracteres',
      merchantCity: 'Francisco Dumont',
    });
    expect(isValidPixPayload(payload)).toBe(true);
    expect(payload).not.toContain('Passa De 25');
    expect(() => buildPixPayload({ pixKey: '  ', merchantName: 'X', merchantCity: 'Y' })).toThrow();
  });
});

describe('isValidPixPayload', () => {
  it('rejeita payload corrompido', () => {
    const payload = buildPixPayload({
      pixKey: '11941321467',
      merchantName: 'Padaria São Miguel',
      merchantCity: 'Francisco Dumont',
      amountCentavos: 100,
    });
    expect(isValidPixPayload(payload)).toBe(true);
    expect(isValidPixPayload(payload.slice(0, -4) + '0000')).toBe(false);
    expect(isValidPixPayload('')).toBe(false);
  });
});

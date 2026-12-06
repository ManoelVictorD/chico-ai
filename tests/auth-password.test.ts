// Política de senha (baseline B1): mín. 12 caracteres, com letra e número.
// Vale para cadastro e troca de senha — o login existente não quebra.
import { describe, expect, it } from 'vitest';
import { validatePassword } from '../src/api/auth';

describe('validatePassword (baseline B1 — mín. 12 caracteres)', () => {
  it('recusa senha de 8 caracteres (regra antiga)', () => {
    expect(() => validatePassword('Abc12345')).toThrow('no mínimo 12 caracteres');
  });

  it('recusa senha de 11 caracteres', () => {
    expect(() => validatePassword('Abc12345678')).toThrow('no mínimo 12 caracteres');
  });

  it('aceita senha de 12 caracteres com letra e número', () => {
    expect(() => validatePassword('Abc123456789')).not.toThrow();
  });

  it('aceita senha longa com letra e número', () => {
    expect(() => validatePassword('Teste2e-2026!')).not.toThrow();
  });

  it('recusa 12 caracteres só com letras', () => {
    expect(() => validatePassword('Abcdefghijkl')).toThrow('letra e número');
  });

  it('recusa 12 caracteres só com números', () => {
    expect(() => validatePassword('123456789012')).toThrow('letra e número');
  });
});

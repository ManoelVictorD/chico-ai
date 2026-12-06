import { describe, expect, it } from 'vitest';
import {
  merchantRegistrationSchema,
  offerSchema,
  productSchema,
} from '../src/api/validation';

describe('merchantRegistrationSchema', () => {
  const base = {
    nome: 'Açougue do Zé',
    categoria_id: 'servicos',
    descricao: 'Carnes e frango',
    endereco: 'Av. Odilon Loures, 100',
    bairro: 'Centro',
    telefone: '(38) 3733-1180',
    whatsapp: '(38) 99875-0466',
    horario_texto: 'seg–sáb 08:00–19:00',
    nome_contato: 'Zé',
  };

  it('aceita cadastro sem CNPJ e sem telefone (só WhatsApp)', () => {
    const r = merchantRegistrationSchema.safeParse({ ...base, telefone: '' });
    expect(r.success).toBe(true);
    // Não existe campo CNPJ no schema — o cadastro NUNCA exige CNPJ.
    expect('cnpj' in (r.success ? r.data : {})).toBe(false);
  });

  it('exige ao menos um contato', () => {
    const r = merchantRegistrationSchema.safeParse({ ...base, telefone: '', whatsapp: '' });
    expect(r.success).toBe(false);
  });

  it('exige chave Pix com tipo, quando informada', () => {
    const ok = merchantRegistrationSchema.safeParse({
      ...base,
      pix_chave: '11941321467',
      pix_tipo: 'telefone',
    });
    expect(ok.success).toBe(true);
    const bad = merchantRegistrationSchema.safeParse({ ...base, pix_chave: '11941321467' });
    expect(bad.success).toBe(false);
  });

  it('exige o tipo sugerido quando a categoria é "outros"', () => {
    const bad = merchantRegistrationSchema.safeParse({
      ...base,
      categoria_id: 'outros',
      categoria_sugerida: '',
    });
    expect(bad.success).toBe(false);
    const ok = merchantRegistrationSchema.safeParse({
      ...base,
      categoria_id: 'outros',
      categoria_sugerida: 'Açougue',
    });
    expect(ok.success).toBe(true);
  });

  it('rejeita nome curto e telefone inválido', () => {
    expect(merchantRegistrationSchema.safeParse({ ...base, nome: 'A' }).success).toBe(false);
    expect(merchantRegistrationSchema.safeParse({ ...base, whatsapp: '123' }).success).toBe(false);
  });
});

describe('productSchema', () => {
  it('aceita preço em centavos e rejeita negativo', () => {
    expect(productSchema.safeParse({ nome: 'Pão', preco_centavos: 1250 }).success).toBe(true);
    expect(productSchema.safeParse({ nome: 'Pão', preco_centavos: -1 }).success).toBe(false);
    expect(productSchema.safeParse({ nome: 'P', preco_centavos: 100 }).success).toBe(false);
  });
});

describe('offerSchema', () => {
  it('exige título e validade no futuro', () => {
    const future = new Date();
    future.setDate(future.getDate() + 7);
    const iso = future.toISOString().slice(0, 10);
    expect(offerSchema.safeParse({ titulo: 'Promoção', valida_ate: iso }).success).toBe(true);
    expect(offerSchema.safeParse({ titulo: 'Promoção', valida_ate: '2020-01-01' }).success).toBe(false);
    expect(offerSchema.safeParse({ titulo: '', valida_ate: iso }).success).toBe(false);
  });
});

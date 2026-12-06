import { describe, expect, it } from 'vitest';
import {
  merchantRegistrationSchema,
  merchantSettingsSchema,
  offerSchema,
  productSchema,
  profileSchema,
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
    // CNPJ é OPCIONAL: o cadastro nunca exige CNPJ — quem tem, informa.
    // (Ausente no cadastro → undefined, não erro.)
    expect(r.success && r.data.cnpj).toBe(undefined);
  });

  it('aceita CNPJ válido (14 dígitos) e rejeita CNPJ malformado', () => {
    const ok = merchantRegistrationSchema.safeParse({ ...base, cnpj: '12.345.678/0001-90' });
    expect(ok.success).toBe(true);
    expect(ok.success && ok.data.cnpj).toBe('12345678000190');
    const bad = merchantRegistrationSchema.safeParse({ ...base, cnpj: '123' });
    expect(bad.success).toBe(false);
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

  it('exige ao menos uma forma de receber o pedido (entrega ou retirada)', () => {
    const bad = merchantRegistrationSchema.safeParse({
      ...base,
      aceita_entrega: false,
      aceita_retirada: false,
    });
    expect(bad.success).toBe(false);
    const ok = merchantRegistrationSchema.safeParse({
      ...base,
      aceita_entrega: false,
      aceita_retirada: true,
    });
    expect(ok.success).toBe(true);
  });

  it('exige a taxa do Mercado Pago quando a chave pública é informada', () => {
    const bad = merchantRegistrationSchema.safeParse({
      ...base,
      mp_public_key: 'APP_USR-123',
    });
    expect(bad.success).toBe(false);
    const ok = merchantRegistrationSchema.safeParse({
      ...base,
      mp_public_key: 'APP_USR-123',
      mp_taxa_percentual: 4.98,
    });
    expect(ok.success).toBe(true);
    const taxaAlta = merchantRegistrationSchema.safeParse({
      ...base,
      mp_public_key: 'APP_USR-123',
      mp_taxa_percentual: 31,
    });
    expect(taxaAlta.success).toBe(false);
  });

  it('aceita entrega, pedido mínimo e tempo de preparo', () => {
    const r = merchantRegistrationSchema.safeParse({
      ...base,
      aceita_entrega: true,
      aceita_retirada: true,
      taxa_entrega_centavos: 500,
      pedido_minimo_centavos: 2000,
      tempo_preparo_min: 30,
    });
    expect(r.success).toBe(true);
    expect(r.success && r.data.taxa_entrega_centavos).toBe(500);
    expect(r.success && r.data.pedido_minimo_centavos).toBe(2000);
    expect(r.success && r.data.tempo_preparo_min).toBe(30);
  });
});

describe('profileSchema', () => {
  it('aceita nome + telefone + endereço e rejeita nome curto', () => {
    const ok = profileSchema.safeParse({
      nome: 'Maria',
      telefone: '(38) 99875-0466',
      endereco: 'Rua São José, 123',
      endereco_complemento: 'Casa',
      endereco_referencia: 'Perto da praça',
    });
    expect(ok.success).toBe(true);
    expect(profileSchema.safeParse({ nome: 'M' }).success).toBe(false);
    expect(profileSchema.safeParse({ nome: 'Maria', telefone: '123' }).success).toBe(false);
  });

  it('aceita só o nome (telefone e endereço são opcionais no cadastro)', () => {
    expect(profileSchema.safeParse({ nome: 'Maria' }).success).toBe(true);
  });
});

describe('merchantSettingsSchema', () => {
  const base = {
    pix_chave: '',
    pix_tipo: '',
    aceita_entrega: true,
    aceita_retirada: true,
    taxa_entrega_centavos: 0,
    pedido_minimo_centavos: 0,
    tempo_preparo_min: null,
    mp_public_key: '',
    mp_taxa_percentual: null,
    mp_ativo: false,
  };

  it('exige chave pública + taxa para ativar o cartão online', () => {
    const bad = merchantSettingsSchema.safeParse({ ...base, mp_ativo: true });
    expect(bad.success).toBe(false);
    const ok = merchantSettingsSchema.safeParse({
      ...base,
      mp_public_key: 'APP_USR-123',
      mp_taxa_percentual: 4.98,
      mp_ativo: true,
    });
    expect(ok.success).toBe(true);
  });

  it('aceita desativar o cartão online sem taxa', () => {
    expect(merchantSettingsSchema.safeParse(base).success).toBe(true);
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

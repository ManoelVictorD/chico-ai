import { describe, expect, it } from 'vitest';
import { digitsOnly, formatPhone, mapsLink, telLink, waLink } from '../src/lib/contacts';
import type { Business } from '../src/lib/types';

function business(over: Partial<Business>): Business {
  return {
    id: 'FD-001',
    nome: 'Padaria São Miguel',
    categoria_id: 'padaria_lanchonete',
    descricao: null,
    endereco: 'Av. Odilon Loures, 239',
    bairro: 'Centro',
    cep: '39387-000',
    latitude: null,
    longitude: null,
    place_id: '1124131862538040',
    telefone: '+55 38 99875-0466',
    whatsapp: '+55 38 99875-0466',
    instagram: null,
    facebook: null,
    website: null,
    pix_chave: null,
    pix_tipo: null,
    horario: null,
    horario_original: null,
    foto_url: null,
    verificado: true,
    status: 'ativo',
    plano_status: 'trial',
    plano_ate: null,
    fonte: 'Google Maps',
    observacao: null,
    cnpj: null,
    aceita_entrega: true,
    aceita_retirada: true,
    taxa_entrega_centavos: 0,
    pedido_minimo_centavos: 0,
    tempo_preparo_min: null,
    mp_public_key: null,
    mp_taxa_percentual: null,
    mp_ativo: false,
    mp_access_token_configurado: false,
    mp_webhook_secret_configurado: false,
    visualizacoes: 0,
    cliques_whatsapp: 0,
    criado_em: '2026-12-06T00:00:00.000Z',
    atualizado_em: '2026-12-06T00:00:00.000Z',
    ...over,
  };
}

describe('digitsOnly / formatPhone', () => {
  it('normaliza e formata telefones', () => {
    expect(digitsOnly('+55 38 99875-0466')).toBe('5538998750466');
    expect(digitsOnly(null)).toBeNull();
    expect(formatPhone('+55 38 99875-0466')).toBe('(38) 99875-0466');
    expect(formatPhone('+55 38 3733-1180')).toBe('(38) 3733-1180');
    expect(formatPhone(null)).toBeNull();
  });
});

describe('waLink / telLink', () => {
  it('gera link wa.me com mensagem do Chico Aí', () => {
    const link = waLink('+55 38 99875-0466', 'Padaria São Miguel');
    expect(link).toContain('https://wa.me/5538998750466?text=');
    expect(decodeURIComponent(link ?? '')).toContain('Padaria São Miguel');
    expect(decodeURIComponent(link ?? '')).toContain('Chico Aí');
    expect(waLink(null, 'X')).toBeNull();
  });

  it('gera link tel:', () => {
    expect(telLink('+55 38 3733-1180')).toBe('tel:+553837331180');
    expect(telLink(null)).toBeNull();
  });
});

describe('mapsLink', () => {
  it('prefere place_id; sem ele, busca por nome + cidade', () => {
    expect(mapsLink(business({}))).toContain('query_place_id=1124131862538040');
    const noPlace = mapsLink(business({ place_id: null }));
    expect(noPlace).toContain('Francisco%20Dumont');
    expect(noPlace).toContain('Padaria');
  });
});

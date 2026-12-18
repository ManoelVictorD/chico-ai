import { describe, expect, it } from 'vitest';
import { matchesQuery, normalize, searchBusinesses } from '../src/lib/search';
import { CATEGORIES, type Business } from '../src/lib/types';

function business(over: Partial<Business>): Business {
  return {
    id: 'FD-001',
    nome: 'Padaria São Miguel',
    categoria_id: 'padaria_lanchonete',
    descricao: 'Pão, bolos e lanches',
    endereco: 'Rua de Lourdes, 239',
    bairro: 'Centro',
    cep: '39387-000',
    latitude: null,
    longitude: null,
    place_id: null,
    telefone: null,
    whatsapp: null,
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

describe('normalize', () => {
  it('tira acento, caixa e pontuação', () => {
    expect(normalize('Farmácia São João!')).toBe('farmacia sao joao');
    expect(normalize('PÃO')).toBe('pao');
  });
});

describe('matchesQuery', () => {
  it('acha sem acento e exige todas as palavras', () => {
    const b = business({});
    expect(matchesQuery(b, 'Padarias & Lanchonetes', 'pao')).toBe(true);
    expect(matchesQuery(b, 'Padarias & Lanchonetes', 'farmacia')).toBe(false);
    expect(matchesQuery(b, 'Padarias & Lanchonetes', 'padaria centro')).toBe(true);
    expect(matchesQuery(b, 'Padarias & Lanchonetes', 'padaria bocaiuva')).toBe(false);
    expect(matchesQuery(b, 'Padarias & Lanchonetes', '')).toBe(true);
  });
});

describe('searchBusinesses', () => {
  it('filtra pela categoria e pelo texto', () => {
    const list = [
      business({}),
      business({ id: 'FD-002', nome: 'DrogaCenter Inova', categoria_id: 'farmacia', descricao: null }),
    ];
    expect(searchBusinesses(list, CATEGORIES, 'farmacia')).toHaveLength(1);
    expect(searchBusinesses(list, CATEGORIES, 'padaria')).toHaveLength(1);
    expect(searchBusinesses(list, CATEGORIES, '')).toHaveLength(2);
  });
});

describe('busca multipalavra exige TODAS as palavras (mutante morto 18/12/2026)', () => {
  it('palavra ausente elimina o resultado mesmo com outra presente', () => {
    const padaria = business({});
    expect(matchesQuery(padaria, 'Padaria', 'padaria miguel')).toBe(true);
    expect(matchesQuery(padaria, 'Padaria', 'padaria inexistente')).toBe(false);
    expect(searchBusinesses([padaria], CATEGORIES, 'padaria inexistente')).toHaveLength(0);
  });
});

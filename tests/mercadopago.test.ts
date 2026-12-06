import { describe, expect, it } from 'vitest';
import {
  lerRetornoMercadoPago,
  mpCheckoutDisponivel,
  mpFeeCentavos,
  mpIndisponivelMotivo,
  mpValorLiquidoCentavos,
} from '../src/lib/mercadopago';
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
    place_id: null,
    telefone: null,
    whatsapp: '+55 38 99875-0466',
    instagram: null,
    facebook: null,
    website: null,
    pix_chave: '11941321467',
    pix_tipo: 'telefone',
    horario: null,
    horario_original: null,
    foto_url: null,
    verificado: true,
    status: 'ativo',
    plano_status: 'trial',
    plano_ate: null,
    fonte: 'cadastro do comerciante',
    observacao: null,
    cnpj: null,
    aceita_entrega: true,
    aceita_retirada: true,
    taxa_entrega_centavos: 0,
    pedido_minimo_centavos: 0,
    tempo_preparo_min: null,
    mp_public_key: 'APP_USR-123',
    mp_taxa_percentual: 4.98,
    mp_ativo: true,
    mp_access_token_configurado: true,
    mp_webhook_secret_configurado: true,
    visualizacoes: 0,
    cliques_whatsapp: 0,
    criado_em: '2026-12-06T00:00:00.000Z',
    atualizado_em: '2026-12-06T00:00:00.000Z',
    ...over,
  };
}

describe('mpFeeCentavos', () => {
  it('calcula a taxa do Mercado Pago sobre o total (arredondada)', () => {
    // R$ 100,00 a 4,98% = R$ 4,98 de taxa.
    expect(mpFeeCentavos(10000, 4.98)).toBe(498);
    // R$ 25,50 a 4,98% = R$ 1,27 (126,99 arredonda para 127).
    expect(mpFeeCentavos(2550, 4.98)).toBe(127);
    expect(mpFeeCentavos(0, 4.98)).toBe(0);
    expect(mpFeeCentavos(10000, 0)).toBe(0);
  });

  it('o valor líquido é o total menos a taxa', () => {
    expect(mpValorLiquidoCentavos(10000, 4.98)).toBe(9502);
    expect(mpValorLiquidoCentavos(10000, 0)).toBe(10000);
  });
});

describe('mpCheckoutDisponivel', () => {
  it('disponível só com MP ativo + chave + taxa + access token', () => {
    expect(mpCheckoutDisponivel(business({}))).toBe(true);
    expect(mpCheckoutDisponivel(business({ mp_ativo: false }))).toBe(false);
    expect(mpCheckoutDisponivel(business({ mp_public_key: null }))).toBe(false);
    expect(mpCheckoutDisponivel(business({ mp_taxa_percentual: null }))).toBe(false);
    expect(mpCheckoutDisponivel(business({ mp_access_token_configurado: false }))).toBe(false);
  });

  it('explica por que está indisponível', () => {
    expect(mpIndisponivelMotivo(business({}))).toBe(null);
    expect(mpIndisponivelMotivo(business({ mp_ativo: false }))).toMatch(/ainda não ativou/);
    expect(mpIndisponivelMotivo(business({ mp_public_key: null }))).toMatch(/ainda não cadastrou/);
    expect(mpIndisponivelMotivo(business({ mp_taxa_percentual: null }))).toMatch(/ainda não configurou a taxa/);
    expect(mpIndisponivelMotivo(business({ mp_access_token_configurado: false }))).toMatch(/sendo ativado/);
  });
});

describe('lerRetornoMercadoPago', () => {
  it('lê o status do retorno do Mercado Pago no hash da URL', () => {
    expect(lerRetornoMercadoPago('#/pedidos?mp=aprovado')).toBe('aprovado');
    expect(lerRetornoMercadoPago('#/pedidos?mp=pendente')).toBe('pendente');
    expect(lerRetornoMercadoPago('#/pedidos?mp=recusado')).toBe('recusado');
    expect(lerRetornoMercadoPago('#/pedidos')).toBe(null);
    expect(lerRetornoMercadoPago('#/')).toBe(null);
    expect(lerRetornoMercadoPago('#/pedidos?mp=outro')).toBe(null);
  });
});

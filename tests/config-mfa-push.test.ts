// Testes de config, MFA e Web Push (elevação 18/12/2026, piso A82):
// módulos que estavam sem cobertura ganham teste real com mocks do
// Supabase/navegador — nenhum segredo, nenhuma rede.
import { afterEach, describe, expect, it, vi } from 'vitest';

const supabaseMock = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('../src/lib/supabase', () => ({
  getSupabase: () => supabaseMock.client,
  isSupabaseConfigured: () => supabaseMock.client !== null,
}));
const repoMock = vi.hoisted(() => ({
  savePushSubscription: vi.fn(async () => undefined),
  removePushSubscription: vi.fn(async () => undefined),
}));
vi.mock('../src/api/directory', () => ({ repo: () => repoMock }));

import { APP_NAME, CITY_NAME, MONETIZACAO, adminWaLink, comissaoDoPedido, formatarReais } from '../src/lib/config';
import { iniciarInscricaoMfa, listarFatoresMfa, removerFatorMfa, verificarInscricaoMfa } from '../src/lib/mfa';
import { VAPID_PUBLIC_KEY, assinaturaPushAtiva, ativarPush, desativarPush, permissaoPush, pushSuportado } from '../src/lib/push';

afterEach(() => {
  supabaseMock.client = null;
  vi.restoreAllMocks();
  repoMock.savePushSubscription.mockClear();
  repoMock.removePushSubscription.mockClear();
});

describe('config', () => {
  it('identidade da cidade e monetização desligada por padrão', () => {
    expect(APP_NAME).toBe('Chico Aí');
    expect(CITY_NAME).toBe('Francisco Dumont');
    expect(MONETIZACAO.tipo).toBe('a_definir');
    expect(comissaoDoPedido(10000)).toBe(0);
  });
  it('adminWaLink monta wa.me só com dígitos e mensagem codificada', () => {
    const link = adminWaLink('Olá, Chico Aí!');
    expect(link).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(link).toContain(encodeURIComponent('Olá, Chico Aí!'));
  });
  it('formatarReais formata centavos em BRL', () => {
    expect(formatarReais(4500)).toContain('45,00');
    expect(formatarReais(0)).toContain('0,00');
  });
});

describe('mfa sem Supabase configurado', () => {
  it('todas as operações falham alto, sem fingir sucesso', async () => {
    await expect(listarFatoresMfa()).rejects.toThrow('Supabase não configurado');
    await expect(iniciarInscricaoMfa()).rejects.toThrow('Supabase não configurado');
    await expect(verificarInscricaoMfa('f1', '123456')).rejects.toThrow('Supabase não configurado');
    await expect(removerFatorMfa('f1')).rejects.toThrow('Supabase não configurado');
  });
});

describe('mfa com Supabase (mock)', () => {
  it('lista, inscreve, verifica e remove fator TOTP', async () => {
    supabaseMock.client = {
      auth: {
        mfa: {
          listFactors: async () => ({ data: { totp: [{ id: 'f1', status: 'verified', created_at: '2026-12-18' }] }, error: null }),
          enroll: async () => ({
            data: { id: 'f2', totp: { uri: 'otpauth://totp/ChicoAi?secret=ABC', secret: 'ABC' } },
            error: null,
          }),
          challenge: async () => ({ data: { id: 'c1' }, error: null }),
          verify: async () => ({ error: null }),
          unenroll: async () => ({ error: null }),
        },
      },
    };
    await expect(listarFatoresMfa()).resolves.toEqual([{ id: 'f1', status: 'verified', created_at: '2026-12-18' }]);
    const inscricao = await iniciarInscricaoMfa();
    expect(inscricao.factorId).toBe('f2');
    expect(inscricao.qrDataUrl).toMatch(/^data:image\/png/);
    await expect(verificarInscricaoMfa('f2', '123 456')).resolves.toBeUndefined();
    await expect(verificarInscricaoMfa('f2', '123')).rejects.toThrow('6 dígitos');
    await expect(removerFatorMfa('f2')).resolves.toBeUndefined();
  });

  it('erro do servidor vira mensagem clara', async () => {
    supabaseMock.client = {
      auth: { mfa: { listFactors: async () => ({ data: null, error: { message: 'boom' } }) } },
    };
    await expect(listarFatoresMfa()).rejects.toThrow('boom');
  });
});

describe('push sem suporte do navegador', () => {
  it('reporta indisponível sem quebrar', async () => {
    // jsdom não tem PushManager/Notification/serviceWorker completos.
    expect(pushSuportado()).toBe(false);
    expect(permissaoPush()).toBe('indisponivel');
    await expect(ativarPush()).resolves.toBe('indisponivel');
    await expect(desativarPush()).resolves.toBeUndefined();
    await expect(assinaturaPushAtiva()).resolves.toBe(false);
    expect(VAPID_PUBLIC_KEY.length).toBeGreaterThan(80);
  });
});

describe('push com suporte (mock do navegador)', () => {
  it('ativa, grava assinatura e desativa removendo do banco', async () => {
    const subscription = {
      endpoint: 'https://push.exemplo/abc',
      getKey: () => new Uint8Array([1, 2, 3]).buffer,
      unsubscribe: vi.fn(async () => true),
    };
    const registration = {
      pushManager: {
        getSubscription: vi.fn(async () => subscription),
        subscribe: vi.fn(async () => subscription),
      },
    };
    Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true });
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted', requestPermission: async () => 'granted' },
      configurable: true,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { ready: Promise.resolve(registration) },
      configurable: true,
    });
    expect(pushSuportado()).toBe(true);
    expect(permissaoPush()).toBe('granted');
    await expect(ativarPush()).resolves.toBe('ativado');
    expect(repoMock.savePushSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'https://push.exemplo/abc' }),
    );
    await expect(assinaturaPushAtiva()).resolves.toBe(true);
    await desativarPush();
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(repoMock.removePushSubscription).toHaveBeenCalledWith('https://push.exemplo/abc');
  });
});

// Controles de sessão — alternativa gratuita aos controles Pro do Supabase
// (inactivity timeout + gestão/revogação de sessões).
// Garante: o timeout dispara após inatividade e reseta com atividade;
// o rótulo do aparelho; o registro/lista/revogação com fail open
// (nunca quebrar o login por falha de rede ou tabela ausente).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSupabase } from '../src/lib/supabase';
import {
  formatLastSeen,
  friendlyDeviceLabel,
  getOrCreateSessionKey,
  getSessionKey,
  isCurrentSessionRevoked,
  listSessions,
  registerSession,
  revokeOtherSessions,
  startInactivityWatch,
  touchSession,
  unregisterSession,
} from '../src/lib/session';

vi.mock('../src/lib/supabase', () => ({
  getSupabase: vi.fn(),
  isSupabaseConfigured: () => true,
}));

const mockedGetSupabase = vi.mocked(getSupabase);

/** Constrói um cliente Supabase falso com builder encadeável (thenable). */
function fakeClient(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.neq = vi.fn(() => builder);
  builder.order = vi.fn(() => builder);
  builder.upsert = vi.fn(() => Promise.resolve(result));
  builder.update = vi.fn(() => builder);
  builder.delete = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(() => Promise.resolve(result));
  builder.then = (resolve: (value: unknown) => void) => Promise.resolve(result).then(resolve);
  const client = { from: vi.fn(() => builder) };
  return { client, builder };
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('friendlyDeviceLabel', () => {
  it('identifica Chrome no Android', () => {
    expect(
      friendlyDeviceLabel(
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome no Android');
  });

  it('identifica Safari no iPhone', () => {
    expect(
      friendlyDeviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari no iPhone/iPad');
  });

  it('identifica Firefox no Windows', () => {
    expect(
      friendlyDeviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0'),
    ).toBe('Firefox no Windows');
  });

  it('não quebra com user-agent vazio', () => {
    expect(friendlyDeviceLabel('')).toBe('Navegador no Sistema desconhecido');
  });
});

describe('formatLastSeen', () => {
  const now = new Date('2026-12-06T18:00:00Z').getTime();
  it('diz "agora mesmo" para segundos atrás', () => {
    expect(formatLastSeen('2026-12-06T17:59:30Z', now)).toBe('agora mesmo');
  });
  it('diz "há X min"', () => {
    expect(formatLastSeen('2026-12-06T17:45:00Z', now)).toBe('há 15 min');
  });
  it('diz "há X h"', () => {
    expect(formatLastSeen('2026-12-06T15:00:00Z', now)).toBe('há 3 h');
  });
  it('mostra a data para mais de um dia', () => {
    expect(formatLastSeen('2026-12-04T10:00:00Z', now)).toContain('04/12/2026');
  });
});

describe('startInactivityWatch', () => {
  it('dispara o callback após o timeout sem atividade', () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    const stop = startInactivityWatch(onTimeout, 1000);
    vi.advanceTimersByTime(999);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    stop();
  });

  it('atividade (tecla) reseta o timer', () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    const stop = startInactivityWatch(onTimeout, 1000);
    vi.advanceTimersByTime(800);
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(800);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    stop();
  });

  it('cleanup cancela o timer e os listeners', () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    const stop = startInactivityWatch(onTimeout, 1000);
    stop();
    vi.advanceTimersByTime(5000);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});

describe('getOrCreateSessionKey', () => {
  it('cria uma chave e a reutiliza (persistente no aparelho)', () => {
    const first = getOrCreateSessionKey();
    expect(first.length).toBeGreaterThan(10);
    expect(getOrCreateSessionKey()).toBe(first);
    expect(getSessionKey()).toBe(first);
  });
});

describe('registro de sessões (fail open)', () => {
  it('registerSession grava a sessão e marca o registro', async () => {
    const { client, builder } = fakeClient({ data: null, error: null });
    mockedGetSupabase.mockReturnValue(client as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await registerSession('user-1');
    expect(client.from).toHaveBeenCalledWith('user_sessions');
    expect(builder.upsert).toHaveBeenCalledTimes(1);
    const payload = (builder.upsert as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[0] as
      | Record<string, unknown>
      | undefined;
    expect(payload?.user_id).toBe('user-1');
    expect(payload?.session_key).toBe(getSessionKey());
    expect(localStorage.getItem('chicoai_session_registered')).toBe('1');
    expect(warn).not.toHaveBeenCalled();
  });

  it('registerSession NÃO lança erro quando o banco falha (fail open)', async () => {
    const { client } = fakeClient({ data: null, error: { message: 'relation does not exist' } });
    mockedGetSupabase.mockReturnValue(client as never);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(registerSession('user-1')).resolves.toBeUndefined();
    expect(localStorage.getItem('chicoai_session_registered')).toBeNull();
  });

  it('listSessions marca a sessão atual e ordena', async () => {
    const key = getOrCreateSessionKey();
    const rows = [
      { session_key: key, device_label: 'Chrome no Android', last_seen_at: '2026-12-06T18:00:00Z', created_at: '2026-12-06T17:00:00Z' },
      { session_key: 'outra', device_label: 'Safari no iPhone/iPad', last_seen_at: '2026-12-06T16:00:00Z', created_at: '2026-12-06T15:00:00Z' },
    ];
    const { client } = fakeClient({ data: rows, error: null });
    mockedGetSupabase.mockReturnValue(client as never);
    const sessions = await listSessions('user-1');
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.isCurrent).toBe(true);
    expect(sessions[1]?.isCurrent).toBe(false);
    expect(sessions[1]?.deviceLabel).toBe('Safari no iPhone/iPad');
  });

  it('listSessions retorna lista vazia quando o banco falha (fail open)', async () => {
    const { client } = fakeClient({ data: null, error: { message: 'boom' } });
    mockedGetSupabase.mockReturnValue(client as never);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(listSessions('user-1')).resolves.toEqual([]);
  });

  it('revokeOtherSessions apaga todas exceto a atual', async () => {
    const key = getOrCreateSessionKey();
    const { client, builder } = fakeClient({ data: null, error: null });
    mockedGetSupabase.mockReturnValue(client as never);
    await revokeOtherSessions('user-1');
    expect(builder.delete).toHaveBeenCalledTimes(1);
    expect(builder.neq).toHaveBeenCalledWith('session_key', key);
  });

  it('isCurrentSessionRevoked retorna true só com ausência CONFIRMADA da linha', async () => {
    getOrCreateSessionKey();
    localStorage.setItem('chicoai_session_registered', '1');
    const { client } = fakeClient({ data: null, error: null });
    mockedGetSupabase.mockReturnValue(client as never);
    await expect(isCurrentSessionRevoked('user-1')).resolves.toBe(true);
  });

  it('isCurrentSessionRevoked retorna false quando a linha existe', async () => {
    getOrCreateSessionKey();
    localStorage.setItem('chicoai_session_registered', '1');
    const { client } = fakeClient({ data: { session_key: getSessionKey() }, error: null });
    mockedGetSupabase.mockReturnValue(client as never);
    await expect(isCurrentSessionRevoked('user-1')).resolves.toBe(false);
  });

  it('isCurrentSessionRevoked retorna false quando nunca registrou (sem flag)', async () => {
    getOrCreateSessionKey();
    const { client } = fakeClient({ data: null, error: null });
    mockedGetSupabase.mockReturnValue(client as never);
    await expect(isCurrentSessionRevoked('user-1')).resolves.toBe(false);
    expect(client.from).not.toHaveBeenCalled();
  });

  it('isCurrentSessionRevoked retorna false quando a consulta falha (fail open)', async () => {
    getOrCreateSessionKey();
    localStorage.setItem('chicoai_session_registered', '1');
    const { client } = fakeClient({ data: null, error: { message: 'boom' } });
    mockedGetSupabase.mockReturnValue(client as never);
    await expect(isCurrentSessionRevoked('user-1')).resolves.toBe(false);
  });

  it('touchSession e unregisterSession não lançam erro sem Supabase', async () => {
    mockedGetSupabase.mockReturnValue(null);
    await expect(touchSession('user-1')).resolves.toBeUndefined();
    await expect(unregisterSession('user-1')).resolves.toBeUndefined();
  });
});

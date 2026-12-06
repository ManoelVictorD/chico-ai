// Verificação de senha vazada (HIBP, k-anonymity) — alternativa gratuita
// ao "Leaked password protection" Pro do Supabase.
// Garante: o hash correto, o k-anonymity (só o prefixo de 5 sai do
// aparelho), o bloqueio quando a senha vazou e o FAIL OPEN quando o
// HIBP está fora do ar (nunca bloquear o usuário por terceiro fora).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PWNED_MESSAGE,
  assertPasswordNotPwned,
  isPasswordPwned,
  sha1Hex,
} from '../src/lib/pwned';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// 'password' → SHA-1 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
// (vetor conhecido do HIBP; prefixo 5BAA6, sufixo 1E4C9B93F3F0682250B6CF8331B7EE68FD8).
const PASSWORD = 'password';
const PREFIX = '5BAA6';
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';
const FULL_HASH = `${PREFIX}${SUFFIX}`;

function responseComVazamento(): Response {
  return new Response(
    `${SUFFIX}:9540356\n0018A45C4D1DEF81644B54AB7F969B88D65:2\n`,
    { status: 200 },
  );
}

function responseSemVazamento(): Response {
  return new Response('0018A45C4D1DEF81644B54AB7F969B88D65:2\n00D4F6E8FA6EECAD2A3AA415EEC418D38EC:5\n', {
    status: 200,
  });
}

describe('sha1Hex', () => {
  it('calcula o SHA-1 correto (vetor conhecido)', async () => {
    await expect(sha1Hex(PASSWORD)).resolves.toBe(FULL_HASH);
  });
});

describe('isPasswordPwned (k-anonymity)', () => {
  it('envia ao HIBP APENAS o prefixo de 5 caracteres — nunca o hash completo nem o sufixo', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(responseSemVazamento()));
    await isPasswordPwned(PASSWORD, fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calls = fetchMock.mock.calls as unknown[][];
    const url = String(calls[0]?.[0]);
    // O caminho é exatamente /range/<prefixo de 5> — nada além disso.
    // (O domínio contém a palavra "passwords", por isso a checagem é no caminho.)
    expect(new URL(url).pathname).toBe(`/range/${PREFIX}`);
    expect(url).not.toContain(FULL_HASH);
    expect(url).not.toContain(SUFFIX);
  });

  it('retorna true quando o sufixo está na resposta do HIBP', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(responseComVazamento()));
    await expect(isPasswordPwned(PASSWORD, fetchMock as unknown as typeof fetch)).resolves.toBe(true);
  });

  it('retorna false quando o sufixo não está na resposta', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(responseSemVazamento()));
    await expect(isPasswordPwned(PASSWORD, fetchMock as unknown as typeof fetch)).resolves.toBe(false);
  });

  it('lança erro quando o HIBP responde HTTP não-OK (ex.: 429)', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('Too Many Requests', { status: 429 })));
    await expect(isPasswordPwned(PASSWORD, fetchMock as unknown as typeof fetch)).rejects.toThrow('HTTP 429');
  });

  it('lança erro quando a rede falha', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(isPasswordPwned(PASSWORD, fetchMock as unknown as typeof fetch)).rejects.toThrow('Failed to fetch');
  });
});

describe('assertPasswordNotPwned (fail open)', () => {
  it('rejeita senha vazada com mensagem clara em pt-BR', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(responseComVazamento()));
    await expect(
      assertPasswordNotPwned(PASSWORD, fetchMock as unknown as typeof fetch),
    ).rejects.toThrow(PWNED_MESSAGE);
  });

  it('aceita senha não vazada', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(responseSemVazamento()));
    await expect(
      assertPasswordNotPwned(PASSWORD, fetchMock as unknown as typeof fetch),
    ).resolves.toBeUndefined();
  });

  it('NÃO bloqueia quando a rede falha (fail open)', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(
      assertPasswordNotPwned(PASSWORD, fetchMock as unknown as typeof fetch),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('NÃO bloqueia quando o HIBP responde erro HTTP (fail open)', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('Erro', { status: 500 })));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(
      assertPasswordNotPwned(PASSWORD, fetchMock as unknown as typeof fetch),
    ).resolves.toBeUndefined();
  });

  it('NÃO bloqueia nem trava quando o HIBP não responde (timeout → fail open)', async () => {
    // Timeout injetável de 10 ms com timers reais: o abort dispara, o
    // fetch rejeita e o cadastro prossegue — sem travar.
    const fetchMock = vi.fn(
      (_url: string, opts?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          opts?.signal?.addEventListener('abort', () =>
            reject(new DOMException('A operação foi abortada.', 'AbortError')),
          );
        }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(
      assertPasswordNotPwned(PASSWORD, fetchMock as unknown as typeof fetch, 10),
    ).resolves.toBeUndefined();
  });
});

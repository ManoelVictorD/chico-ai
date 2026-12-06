// Verificação de senha vazada — alternativa GRATUITA ao "Leaked password
// protection" do Supabase, que só existe no plano Pro (o painel do projeto
// Free rejeita ligar a proteção: "available on Pro Plans and up").
//
// Usa a API gratuita do HaveIBeenPwned (HIBP) com k-anonymity:
//   1. O SHA-1 da senha é calculado LOCALMENTE, no aparelho (Web Crypto).
//   2. Ao HIBP vão APENAS os 5 primeiros caracteres hex do hash.
//   3. O HIBP devolve os sufixos vazados com esse prefixo; a comparação
//      com o restante do hash é feita LOCALMENTE.
// A senha completa e o hash completo NUNCA saem do aparelho.
//
// FAIL OPEN: se o HIBP estiver fora do ar, sem rede, com timeout ou sem
// Web Crypto (contexto não seguro), o cadastro/troca de senha PROSSEGUE
// (só registra em log) — uma indisponibilidade de terceiro nunca pode
// bloquear o usuário. A checagem vale para CADASTRO e TROCA de senha
// (src/api/auth.ts) — os mesmos eventos que a proteção Pro cobriria.
//
// Limitação honesta: a checagem é feita no app (o único caminho de
// cadastro/troca suportado). Uma chamada direta à API do Supabase Auth
// contornaria a verificação — o mitigador é o mínimo de 12 caracteres
// aplicado também no provedor (Auth → Policies → Email). O login com
// Google e o magic link não usam senha, então não precisam da checagem.

/** Mensagem exibida quando a senha já apareceu em vazamentos. */
export const PWNED_MESSAGE =
  'Essa senha já apareceu em vazamentos de dados. Escolha outra senha, por favor.';

/** URL base da API de senhas vazadas (k-anonymity). */
export const HIBP_RANGE_URL = 'https://api.pwnedpasswords.com/range/';

/** Tempo máximo de espera pelo HIBP antes de liberar (fail open). */
export const HIBP_TIMEOUT_MS = 5000;

/** SHA-1 em hexadecimal maiúsculo (Web Crypto — local, sem rede). */
export async function sha1Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto indisponível neste navegador.');
  const data = new TextEncoder().encode(text);
  const digest = await subtle.digest('SHA-1', data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

/**
 * A senha já apareceu em vazamentos conhecidos?
 * Lança erro quando a checagem NÃO pôde ser feita (sem rede, HIBP fora
 * do ar, timeout, HTTP não-OK ou sem Web Crypto) — quem chama decide
 * o que fazer (o fluxo do app opta por fail open, ver
 * `assertPasswordNotPwned`). O `fetchFn` injetável existe para testes.
 */
export async function isPasswordPwned(
  password: string,
  fetchFn: typeof fetch = globalThis.fetch,
  timeoutMs: number = HIBP_TIMEOUT_MS,
): Promise<boolean> {
  const hash = await sha1Hex(password);
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${HIBP_RANGE_URL}${prefix}`, {
      // Add-Padding: o HIBP devolve linhas com padding para não revelar
      // se o prefixo é comum — boa prática de privacidade do k-anonymity.
      headers: { 'Add-Padding': 'true' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HIBP respondeu HTTP ${res.status}.`);
    const body = await res.text();
    // Cada linha é "SUFIXO:QUANTIDADE". Comparação local, sem rede.
    return body.split('\n').some((line) => {
      const [lineSuffix] = line.trim().split(':');
      return lineSuffix !== undefined && lineSuffix.toUpperCase() === suffix;
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Rejeita a senha se ela já vazou; prossegue (fail open) se a checagem
 * não pôde ser feita — registra o motivo em log e NÃO bloqueia.
 */
export async function assertPasswordNotPwned(
  password: string,
  fetchFn: typeof fetch = globalThis.fetch,
  timeoutMs: number = HIBP_TIMEOUT_MS,
): Promise<void> {
  let pwned: boolean;
  try {
    pwned = await isPasswordPwned(password, fetchFn, timeoutMs);
  } catch (err) {
    console.warn(
      '[chico-ai] Verificação de senha vazada indisponível — prosseguindo sem bloquear.',
      err instanceof Error ? err.message : err,
    );
    return;
  }
  if (pwned) throw new Error(PWNED_MESSAGE);
}

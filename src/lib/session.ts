// Controles de sessão — alternativa GRATUITA aos controles Pro do Supabase
// ("time-box user sessions", "inactivity timeout" e "single session per
// user" — todos só existem no plano Pro; o painel do projeto Free informa
// "only available on the Pro Plan and above").
//
// O QUE O APP FAZ DE GRAÇA (neste módulo):
//   1. TIMEOUT DE INATIVIDADE (30 min): sem atividade (toque, tecla,
//      rolagem) o app encerra a sessão com aviso. Equivale ao controle
//      de inatividade do Pro — só que no cliente, sem custo.
//   2. GESTÃO DE SESSÕES (tabela public.user_sessions, migration 018):
//      cada aparelho/navegador registra uma sessão; o usuário vê as
//      sessões ativas na tela da conta e pode "Encerrar outras sessões".
//      Quando uma sessão é revogada em outro aparelho, este aparelho sai
//      sozinho na próxima vez que voltar a ficar visível.
//
// FAIL OPEN EM TUDO: se a tabela ainda não existir (migration 018 não
// aplicada), sem rede ou sem Supabase, nada aqui quebra o login nem o
// uso do app — as funções de registro/lista só registram em log e
// prosseguem. A revogação só age quando a ausência da linha é CONFIRMADA
// (nunca por erro de rede) e só depois de um registro bem-sucedido.
//
// O QUE CONTINUA EXIGINDO O PRO (limitação honesta): tempo máximo
// absoluto de sessão (time-box) aplicado no SERVIDOR e revogação de
// refresh tokens no servidor — o app não tem como invalidar o token de
// outro aparelho diretamente; ele invalida a LINHA da sessão, e o outro
// aparelho sai quando volta a ficar visível. Sessões que nunca mais
// voltarem ao app expiram sozinhas com o refresh token (padrão do Auth).

import { getSupabase } from './supabase';

/** Inatividade máxima antes de encerrar a sessão (30 minutos). */
export const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;

/** Eventos que contam como atividade do usuário. */
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'] as const;

/**
 * Observa inatividade e chama `onTimeout` após `timeoutMs` sem atividade.
 * Devolve a função de limpeza (remove listeners e cancela o timer).
 */
export function startInactivityWatch(
  onTimeout: () => void,
  timeoutMs: number = INACTIVITY_TIMEOUT_MS,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(onTimeout, timeoutMs);
  };
  const onActivity = () => reset();
  for (const event of ACTIVITY_EVENTS) {
    window.addEventListener(event, onActivity, { passive: true });
  }
  reset();
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    for (const event of ACTIVITY_EVENTS) {
      window.removeEventListener(event, onActivity);
    }
  };
}

const SESSION_KEY_STORAGE = 'chicoai_session_id';
const SESSION_REGISTERED_FLAG = 'chicoai_session_registered';

/** Chave desta sessão (navegador/aparelho) — criada uma vez e guardada. */
export function getOrCreateSessionKey(): string {
  const existing = localStorage.getItem(SESSION_KEY_STORAGE);
  if (existing) return existing;
  const key =
    typeof crypto?.randomUUID === 'function'
      ? crypto.randomUUID()
      : [...crypto.getRandomValues(new Uint8Array(16))]
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
  localStorage.setItem(SESSION_KEY_STORAGE, key);
  return key;
}

/** Chave da sessão, se já existir (não cria — para checagens seguras). */
export function getSessionKey(): string | null {
  return localStorage.getItem(SESSION_KEY_STORAGE);
}

/** Rótulo amigável do aparelho a partir do user-agent (função pura, testável). */
export function friendlyDeviceLabel(userAgent: string): string {
  const ua = userAgent || '';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iPhone/iPad'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Macintosh|Mac OS X/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Sistema desconhecido';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Navegador';
  return `${browser} no ${os}`;
}

/** "há 5 min" / "há 2 h" / data — para a lista de sessões (função pura, testável). */
export function formatLastSeen(iso: string, nowMs: number = Date.now()): string {
  const diffMs = nowMs - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return 'agora mesmo';
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'agora mesmo';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export interface ActiveSession {
  sessionKey: string;
  deviceLabel: string | null;
  lastSeenAt: string;
  createdAt: string;
  isCurrent: boolean;
}

/**
 * Registra (ou atualiza) a sessão deste aparelho. Fail open: nunca lança
 * erro — se a tabela não existir ou a rede falhar, só registra em log.
 */
export async function registerSession(userId: string): Promise<void> {
  const client = getSupabase();
  if (!client) return;
  try {
    const sessionKey = getOrCreateSessionKey();
    const { error } = await client.from('user_sessions').upsert(
      {
        user_id: userId,
        session_key: sessionKey,
        device_label: friendlyDeviceLabel(navigator.userAgent),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'session_key' },
    );
    if (error) throw error;
    localStorage.setItem(SESSION_REGISTERED_FLAG, '1');
  } catch (err) {
    console.warn(
      '[chico-ai] Não foi possível registrar a sessão (prosseguindo).',
      err instanceof Error ? err.message : err,
    );
  }
}

/** Atualiza o "visto por último" desta sessão (heartbeat). Fail open. */
export async function touchSession(userId: string): Promise<void> {
  const client = getSupabase();
  const sessionKey = getSessionKey();
  if (!client || !sessionKey) return;
  try {
    const { error } = await client
      .from('user_sessions')
      .update({ last_seen_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('session_key', sessionKey);
    if (error) throw error;
  } catch (err) {
    console.warn(
      '[chico-ai] Não foi possível atualizar a sessão (prosseguindo).',
      err instanceof Error ? err.message : err,
    );
  }
}

/** Sessões ativas do usuário (a atual marcada). Erro → lista vazia (fail open). */
export async function listSessions(userId: string): Promise<ActiveSession[]> {
  const client = getSupabase();
  if (!client) return [];
  try {
    const { data, error } = await client
      .from('user_sessions')
      .select('session_key, device_label, last_seen_at, created_at')
      .eq('user_id', userId)
      .order('last_seen_at', { ascending: false });
    if (error) throw error;
    const current = getSessionKey();
    return (data ?? []).map((row) => ({
      sessionKey: row.session_key as string,
      deviceLabel: (row.device_label as string | null) ?? null,
      lastSeenAt: row.last_seen_at as string,
      createdAt: row.created_at as string,
      isCurrent: row.session_key === current,
    }));
  } catch (err) {
    console.warn(
      '[chico-ai] Não foi possível listar as sessões.',
      err instanceof Error ? err.message : err,
    );
    return [];
  }
}

/**
 * Encerra TODAS as sessões do usuário, exceto a deste aparelho.
 * Lança erro se não conseguir (a tela mostra a mensagem ao usuário).
 */
export async function revokeOtherSessions(userId: string): Promise<void> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const sessionKey = getOrCreateSessionKey();
  const { error } = await client
    .from('user_sessions')
    .delete()
    .eq('user_id', userId)
    .neq('session_key', sessionKey);
  if (error) throw new Error('Não foi possível encerrar as outras sessões.');
}

/**
 * Esta sessão foi revogada em outro aparelho? Só responde "sim" quando a
 * ausência da linha é CONFIRMADA (consulta OK, sem linha) e este aparelho
 * já tinha registrado a sessão antes. Erro de rede, tabela ausente ou
 * sessão nunca registrada → NÃO revogada (fail open).
 */
export async function isCurrentSessionRevoked(userId: string): Promise<boolean> {
  const client = getSupabase();
  const sessionKey = getSessionKey();
  if (!client || !sessionKey) return false;
  if (localStorage.getItem(SESSION_REGISTERED_FLAG) !== '1') return false;
  try {
    const { data, error } = await client
      .from('user_sessions')
      .select('session_key')
      .eq('user_id', userId)
      .eq('session_key', sessionKey)
      .maybeSingle();
    if (error) return false;
    return data === null;
  } catch {
    return false;
  }
}

/** Remove a sessão deste aparelho (na saída — higiene, fail open). */
export async function unregisterSession(userId: string): Promise<void> {
  const client = getSupabase();
  const sessionKey = getSessionKey();
  localStorage.removeItem(SESSION_REGISTERED_FLAG);
  if (!client || !sessionKey) return;
  try {
    await client.from('user_sessions').delete().eq('user_id', userId).eq('session_key', sessionKey);
  } catch {
    // Saída não pode falhar por causa da limpeza da sessão.
  }
}

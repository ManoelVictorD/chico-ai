// Som de notificações do Chico Aí (decisão do Manoel, 2026-12-06 ~15:01).
//
// Quando uma notificação chega (novo pedido, mudança de status, nova
// mensagem, reclamação, resolução), o app toca um som de alerta curto e
// agradável — além da notificação visual/in-app.
//
// COMO TOCA (PWA, Android + iOS): Web Audio API, com os tons GERADOS no
// código (oscilador) — nenhum arquivo de áudio, nenhum som com copyright.
// Dois tons:
//   - 'pedido' (novo pedido para o comerciante): mais marcante — duas notas
//     (880 Hz + 1318 Hz), porque o comerciante não pode perder um pedido.
//   - 'suave' (mudança de status, mensagem, reclamação, resolução): uma
//     nota suave (660 Hz) — um "ding" curto, não irritante.
//
// LIMITAÇÕES (honestas, registradas):
// - iOS (Safari): o áudio só toca DEPOIS de uma interação do usuário com a
//   página (política do Safari — o AudioContext nasce suspenso). Por isso o
//   app "desbloqueia" o áudio no primeiro toque/clique (ver desbloquearSom,
//   chamado pelo App.tsx). Antes de qualquer interação, não há som.
// - Modo silencioso: o som respeita o modo silencioso do aparelho — o
//   navegador/sistema já cuida disso (o app NÃO contorna e NÃO força o som).
// - O som só toca quando há uma NOTIFICAÇÃO REAL (um evento novo). Nunca
//   toca à toa, nem em loop.
//
// CONFIGURAÇÃO: o usuário pode ligar/desligar o som nas configurações da
// conta (#/conta). O padrão é LIGADO. A preferência fica no aparelho
// (localStorage) — não é dado pessoal, não vai para o banco.

const CHAVE_SOM = 'chico-ai:som-notificacoes';

let audioCtx: AudioContext | null = null;
let desbloqueado = false;

/** O som de notificações está ativo? (padrão: LIGADO). */
export function somAtivo(): boolean {
  try {
    return localStorage.getItem(CHAVE_SOM) !== '0';
  } catch {
    return true;
  }
}

/** Liga/desliga o som de notificações (preferência do usuário). */
export function definirSomAtivo(ativo: boolean): void {
  try {
    localStorage.setItem(CHAVE_SOM, ativo ? '1' : '0');
  } catch {
    // localStorage indisponível — o som segue o padrão (ligado).
  }
}

/**
 * Desbloqueia o áudio (iOS/Safari): o AudioContext só pode tocar depois de
 * uma interação do usuário. Chamar no primeiro toque/clique da página.
 * Pode ser chamado várias vezes — depois da primeira, não faz nada.
 */
export function desbloquearSom(): void {
  if (desbloqueado) return;
  try {
    const Ctx = window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    desbloqueado = true;
  } catch {
    // Sem Web Audio API neste navegador — sem som (o app segue normal).
  }
}

function tocarNota(frequencia: number, inicio: number, duracao: number, volume: number): void {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + inicio;
  const osc = audioCtx.createOscillator();
  const ganho = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequencia, t0);
  ganho.gain.setValueAtTime(0.0001, t0);
  ganho.gain.exponentialRampToValueAtTime(volume, t0 + 0.02);
  ganho.gain.exponentialRampToValueAtTime(0.0001, t0 + duracao);
  osc.connect(ganho);
  ganho.connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + duracao + 0.05);
}

export type TipoSomNotificacao = 'pedido' | 'suave';

/**
 * Toca o som da notificação (só se o som estiver ativo e o áudio tiver sido
 * desbloqueado por uma interação do usuário). Não faz nada se não houver
 * Web Audio API ou se o som estiver desligado.
 */
export function tocarSomNotificacao(tipo: TipoSomNotificacao = 'suave'): void {
  if (!somAtivo()) return;
  if (!desbloqueado) return;
  try {
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
      return;
    }
    if (tipo === 'pedido') {
      // Novo pedido: duas notas marcantes (880 Hz + 1318 Hz).
      tocarNota(880, 0, 0.35, 0.25);
      tocarNota(1318, 0.12, 0.4, 0.22);
    } else {
      // Status/mensagem/reclamação: um "ding" suave (660 Hz).
      tocarNota(660, 0, 0.3, 0.18);
    }
  } catch {
    // O som nunca pode quebrar o app — silêncio é melhor que erro.
  }
}

/**
 * O tipo de som de uma notificação (pelo tipo dela, vindo do banco).
 * 'pedido_recebido' (novo pedido) usa o som marcante; o resto usa o suave.
 */
export function somParaTipoNotificacao(tipo: string): TipoSomNotificacao {
  return tipo === 'pedido_recebido' ? 'pedido' : 'suave';
}

// MFA/TOTP do admin — verificação em duas etapas com o app autenticador
// (Google Authenticator, Authy, 1Password…). Gratuito, sem SMS (removido
// por decisão do Manoel): o Supabase Auth MFA gera o segredo TOTP, o admin
// escaneia o QR no app autenticador e confirma com o código de 6 dígitos.
//
// O QR é gerado AQUI (pacote qrcode, a partir do otpauth:// devolvido pelo
// enroll) — não dependemos do formato do qr_code do servidor. O segredo
// também aparece como texto, para digitação manual.
// Sem bloqueio de acesso (decisão): o admin sem MFA vê um aviso, mas não é
// trancado para fora — o bloqueio total seria risco de lockout. A cobrança
// do MFA é processo (o Manoel decide se vira obrigatório).

import QRCode from 'qrcode';
import { getSupabase } from './supabase';

export interface TotpFactor {
  id: string;
  status: 'verified' | 'unverified';
  created_at: string;
}

export interface MfaEnrollment {
  factorId: string;
  /** QR como data URL (PNG) para exibir na tela. */
  qrDataUrl: string;
  /** Segredo TOTP (para digitar à mão no app autenticador). */
  secret: string;
  /** URI otpauth:// completa. */
  uri: string;
}

export async function listarFatoresMfa(): Promise<TotpFactor[]> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { data, error } = await client.auth.mfa.listFactors();
  if (error) throw new Error(`Falha ao listar os fatores de MFA: ${error.message}`);
  return (data?.totp ?? []).map((f) => ({
    id: f.id,
    status: f.status as TotpFactor['status'],
    created_at: f.created_at,
  }));
}

/** Inicia a inscrição: cria o fator TOTP e devolve o QR + o segredo. */
export async function iniciarInscricaoMfa(): Promise<MfaEnrollment> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Chico Aí — admin' });
  if (error || !data) throw new Error(`Falha ao iniciar a verificação em duas etapas: ${error?.message ?? 'sem retorno'}`);
  const uri = data.totp.uri;
  const qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
  return { factorId: data.id, qrDataUrl, secret: data.totp.secret, uri };
}

/** Confirma a inscrição com o código de 6 dígitos do app autenticador. */
export async function verificarInscricaoMfa(factorId: string, codigo: string): Promise<void> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const codigoLimpo = codigo.replace(/\D/g, '');
  if (codigoLimpo.length !== 6) throw new Error('Digite o código de 6 dígitos do app autenticador.');
  const { data: desafio, error: errDesafio } = await client.auth.mfa.challenge({ factorId });
  if (errDesafio || !desafio) throw new Error(`Falha ao pedir o desafio de verificação: ${errDesafio?.message ?? 'sem retorno'}`);
  const { error } = await client.auth.mfa.verify({ factorId, challengeId: desafio.id, code: codigoLimpo });
  if (error) throw new Error(`Código inválido ou expirado: ${error.message}`);
}

export async function removerFatorMfa(factorId: string): Promise<void> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { error } = await client.auth.mfa.unenroll({ factorId });
  if (error) throw new Error(`Falha ao remover o fator de MFA: ${error.message}`);
}

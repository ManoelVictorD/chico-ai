// Autenticação via Supabase Auth — o app é ONLINE e a conta é OBRIGATÓRIA
// para pedir, favoritar e gerenciar um comércio (como no iFood: navegar
// no diretório é livre, mas pedir e vender exigem conta). Sem conta não
// há pedido, favorito nem cadastro de comerciante.
//
// Cadastro do usuário (estilo iFood): nome, e-mail, telefone e endereço
// de entrega; senha forte (mín. 12 caracteres, com letra e número —
// baseline de segurança B1) e verificação de senha vazada (HaveIBeenPwned,
// k-anonymity — alternativa gratuita ao "Leaked password protection" Pro
// do Supabase; ver src/lib/pwned.ts). Recuperação de senha por e-mail
// (link do Supabase). Edição de perfil (nome, telefone, endereço) na tela
// da conta.
// OTP por WhatsApp/telefone NÃO cabe no free tier do Supabase (exige
// Twilio pago) — registrado em docs/architecture.md como limitação
// honesta do free tier.

import { getSupabase, isSupabaseConfigured } from '../lib/supabase';
import { assertPasswordNotPwned } from '../lib/pwned';
import { unregisterSession } from '../lib/session';

export type UserRole = 'morador' | 'comerciante' | 'admin';

export interface AuthUser {
  id: string;
  email: string | null;
  /** Nome do usuário (perfil). */
  nome: string | null;
  /** Telefone (perfil, E.164). */
  telefone: string | null;
  /** Endereço de entrega (perfil). */
  endereco: string | null;
  /** Complemento do endereço (perfil). */
  endereco_complemento: string | null;
  /** Ponto de referência (perfil). */
  endereco_referencia: string | null;
  role: UserRole;
}

export function authAvailable(): boolean {
  return isSupabaseConfigured();
}

export interface UserProfileData {
  nome: string | null;
  telefone: string | null;
  endereco: string | null;
  endereco_complemento: string | null;
  endereco_referencia: string | null;
}

/** Sessão atual (null se não logado ou sem Supabase). */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const client = getSupabase();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  const session = data.session;
  if (!session) return null;
  // O perfil vem da tabela profiles — nunca do token do cliente.
  const { data: profile } = await client
    .from('profiles')
    .select('role, nome, telefone, endereco, endereco_complemento, endereco_referencia')
    .eq('id', session.user.id)
    .maybeSingle();
  const p = (profile ?? {}) as Record<string, string | null>;
  return {
    id: session.user.id,
    email: session.user.email ?? null,
    nome: p.nome ?? null,
    telefone: p.telefone ?? null,
    endereco: p.endereco ?? null,
    endereco_complemento: p.endereco_complemento ?? null,
    endereco_referencia: p.endereco_referencia ?? null,
    role: (p.role as UserRole | undefined) ?? 'morador',
  };
}

export interface SignUpInput {
  email: string;
  password: string;
  nome: string;
  /** Telefone (opcional no cadastro; exigido para pedir com entrega). */
  telefone?: string | null;
  /** Endereço de entrega (opcional no cadastro; exigido para pedir). */
  endereco?: string | null;
  endereco_complemento?: string | null;
  endereco_referencia?: string | null;
}

/** Cadastro com email + senha forte. O perfil nasce 'morador' (trigger). */
export async function signUp(input: SignUpInput): Promise<AuthUser> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  validatePassword(input.password);
  // Senha vazada (HaveIBeenPwned, k-anonymity — alternativa gratuita ao
  // "Leaked password protection" Pro do Supabase): rejeita antes de criar
  // a conta. Se o HIBP estiver fora do ar, prossegue (fail open).
  await assertPasswordNotPwned(input.password);
  const { data, error } = await client.auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: {
      data: {
        nome: input.nome.trim(),
        telefone: input.telefone?.trim() || null,
        endereco: input.endereco?.trim() || null,
        endereco_complemento: input.endereco_complemento?.trim() || null,
        endereco_referencia: input.endereco_referencia?.trim() || null,
      },
    },
  });
  if (error) throw new Error(traduzirErroAuth(error.message));
  if (!data.user) throw new Error('Não foi possível criar a conta.');
  const { data: profile } = await client
    .from('profiles')
    .select('role, nome, telefone, endereco, endereco_complemento, endereco_referencia')
    .eq('id', data.user.id)
    .maybeSingle();
  const p = (profile ?? {}) as Record<string, string | null>;
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    nome: p.nome ?? input.nome.trim(),
    telefone: p.telefone ?? input.telefone?.trim() ?? null,
    endereco: p.endereco ?? input.endereco?.trim() ?? null,
    endereco_complemento: p.endereco_complemento ?? input.endereco_complemento?.trim() ?? null,
    endereco_referencia: p.endereco_referencia ?? input.endereco_referencia?.trim() ?? null,
    role: (p.role as UserRole | undefined) ?? 'morador',
  };
}

export async function signIn(email: string, password: string): Promise<AuthUser> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw new Error(traduzirErroAuth(error.message));
  if (!data.user) throw new Error('Não foi possível entrar.');
  const user = await getCurrentUser();
  if (!user) throw new Error('Não foi possível carregar seu perfil.');
  return user;
}

export async function signOut(): Promise<void> {
  const client = getSupabase();
  if (!client) return;
  // Limpa a sessão deste aparelho (fail open — a saída nunca falha por
  // causa da limpeza; ver src/lib/session.ts).
  try {
    const { data } = await client.auth.getSession();
    if (data.session) await unregisterSession(data.session.user.id);
  } catch {
    // ignora — a saída prossegue
  }
  await client.auth.signOut();
}

/** Atualiza o perfil do usuário logado (nome, telefone, endereço).
 *  O papel NÃO pode ser alterado aqui (só o admin muda papel). */
export async function updateProfile(patch: Partial<UserProfileData>): Promise<AuthUser> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { data: session } = await client.auth.getSession();
  if (!session.session) throw new Error('Entre com sua conta para editar o perfil.');
  const update: Record<string, string | null> = { updated_at: new Date().toISOString() };
  if (patch.nome !== undefined) {
    const nome = patch.nome?.trim() ?? '';
    if (nome.length < 2) throw new Error('Informe seu nome (mín. 2 letras).');
    update.nome = nome;
  }
  if (patch.telefone !== undefined) update.telefone = patch.telefone?.trim() || null;
  if (patch.endereco !== undefined) update.endereco = patch.endereco?.trim() || null;
  if (patch.endereco_complemento !== undefined) {
    update.endereco_complemento = patch.endereco_complemento?.trim() || null;
  }
  if (patch.endereco_referencia !== undefined) {
    update.endereco_referencia = patch.endereco_referencia?.trim() || null;
  }
  const { error } = await client
    .from('profiles')
    .update(update)
    .eq('id', session.session.user.id);
  if (error) throw new Error(`Não foi possível salvar o perfil: ${error.message}`);
  const user = await getCurrentUser();
  if (!user) throw new Error('Não foi possível carregar seu perfil.');
  return user;
}

/** Recuperação de senha por e-mail (link de redefinição do Supabase). */
export async function resetPassword(email: string): Promise<void> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/#/conta`,
  });
  if (error) throw new Error(traduzirErroAuth(error.message));
}

/**
 * Troca de senha de quem já está logado. A mesma política do cadastro
 * (mín. 12 caracteres, letra + número — baseline B1) vale aqui.
 */
export async function changePassword(newPassword: string): Promise<void> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  validatePassword(newPassword);
  // Mesma verificação de senha vazada do cadastro (a troca pós-recuperação
  // por e-mail também passa por aqui — o usuário logado usa este formulário).
  await assertPasswordNotPwned(newPassword);
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw new Error(traduzirErroAuth(error.message));
}

/**
 * Login com Google (OAuth 2.0 — provedor habilitado no Supabase Auth).
 * O usuário autoriza no Google (nenhuma senha é compartilhada com o app) e
 * o Supabase gerencia os tokens. O perfil é criado pelo mesmo trigger
 * (handle_new_user) — o login social respeita a mesma arquitetura segura
 * (RLS, papel 'morador' por padrão, confirmação de e-mail do Google).
 * O redirect volta para a raiz do app (sem hash) para o Supabase detectar
 * o código na query string (o app usa hash routing — o código dentro do
 * hash não seria detectado). Depois do login, o usuário cai na tela inicial.
 * Se o provedor Google ainda não estiver habilitado no painel, o Supabase
 * devolve erro e a mensagem explica (o e-mail/senha continua funcionando).
 */
export async function signInWithGoogle(): Promise<void> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/chico-ai/`,
    },
  });
  if (error) throw new Error(traduzirErroAuth(error.message));
  // O navegador é redirecionado para o Google — não há retorno aqui.
}

/**
 * Login por link de e-mail (sem senha — "magic link").
 * O usuário recebe um link por e-mail e entra com um toque. É uma
 * alternativa facilitada ao e-mail/senha (nada para lembrar). O perfil é
 * criado pelo mesmo trigger; o nome pode ser completado na tela da conta.
 */
export async function signInWithEmailLink(email: string): Promise<void> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  const { error } = await client.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: `${window.location.origin}/chico-ai/`,
    },
  });
  if (error) throw new Error(traduzirErroAuth(error.message));
}

/** Política de senha (baseline B1) — exportada para teste. */
export function validatePassword(password: string): void {
  // Baseline B1: senha mínima de 12 caracteres (antes: 8). Vale para
  // CADASTRO e TROCA de senha — o login existente não quebra (quem já tem
  // senha de 8 caracteres continua entrando; a regra só barra senha nova
  // fraca). O E2E já usa senha de 12+ caracteres ('Teste2e-2026!').
  if (password.length < 12) {
    throw new Error('A senha precisa de no mínimo 12 caracteres.');
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error('A senha precisa ter letra e número.');
  }
}

/** Mensagens do Supabase em pt-BR, sem vazar detalhe interno. */
function traduzirErroAuth(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('user already registered')) return 'Já existe uma conta com este e-mail.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar (olhe a caixa de entrada).';
  if (m.includes('too many requests')) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  if (m.includes('provider is not enabled') || m.includes('unsupported provider')) return 'O login com Google ainda não está ativado. Entre com e-mail e senha.';
  if (m.includes('otp') && m.includes('expired')) return 'O link expirou. Peça um novo link por e-mail.';
  if (m.includes('password')) return 'Senha inválida.';
  return 'Não foi possível concluir. Tente novamente.';
}

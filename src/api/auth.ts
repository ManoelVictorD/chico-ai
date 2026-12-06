// Autenticação via Supabase Auth — o app é local-first e funciona SEM conta
// para moradores (ver o diretório, favoritar no aparelho, pedir por WhatsApp).
// A conta é necessária SÓ para: comerciante (gerenciar seu negócio/pedidos),
// admin, favoritos em mais de um aparelho e pedidos com histórico.
// Email + senha forte (mín. 8 caracteres, com letra e número). OTP por
// WhatsApp/telefone NÃO cabe no free tier do Supabase (exige Twilio pago) —
// registrado em docs/architecture.md como limitação honesta do free tier.

import { getSupabase, isSupabaseConfigured } from '../lib/supabase';

export type UserRole = 'morador' | 'comerciante' | 'admin';

export interface AuthUser {
  id: string;
  email: string | null;
  role: UserRole;
}

export function authAvailable(): boolean {
  return isSupabaseConfigured();
}

/** Sessão atual (null se não logado ou sem Supabase). */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const client = getSupabase();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  const session = data.session;
  if (!session) return null;
  // O papel vem do perfil (tabela profiles) — nunca do token do cliente.
  const { data: profile } = await client
    .from('profiles')
    .select('role')
    .eq('id', session.user.id)
    .maybeSingle();
  const role = (profile?.role as UserRole | undefined) ?? 'morador';
  return { id: session.user.id, email: session.user.email ?? null, role };
}

/** Cadastro com email + senha forte. O perfil nasce 'morador' (trigger). */
export async function signUp(email: string, password: string, nome: string): Promise<AuthUser> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado.');
  validatePassword(password);
  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { data: { nome: nome.trim() } },
  });
  if (error) throw new Error(traduzirErroAuth(error.message));
  if (!data.user) throw new Error('Não foi possível criar a conta.');
  const { data: profile } = await client
    .from('profiles')
    .select('role')
    .eq('id', data.user.id)
    .maybeSingle();
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    role: (profile?.role as UserRole | undefined) ?? 'morador',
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
  const { data: profile } = await client
    .from('profiles')
    .select('role')
    .eq('id', data.user.id)
    .maybeSingle();
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    role: (profile?.role as UserRole | undefined) ?? 'morador',
  };
}

export async function signOut(): Promise<void> {
  const client = getSupabase();
  if (!client) return;
  await client.auth.signOut();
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

function validatePassword(password: string): void {
  if (password.length < 8) {
    throw new Error('A senha precisa de no mínimo 8 caracteres.');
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
  if (m.includes('password')) return 'Senha inválida.';
  return 'Não foi possível concluir. Tente novamente.';
}

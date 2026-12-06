// Cliente Supabase — o ÚNICO back-end do Chico Aí (Postgres + Auth +
// Storage, free tier). O app é ONLINE e EXIGE o Supabase: sem as variáveis
// configuradas, ele NÃO funciona em modo local nem offline — mostra a tela
// de "configuração pendente" (ver App.tsx) e aguarda o projeto existir.
//
// SEGURANÇA: o cliente usa SÓ a anon key (VITE_SUPABASE_ANON_KEY), que é
// pública por desenho — a proteção real é o RLS em todas as tabelas. A
// service_role key NUNCA entra no cliente (nem em .env do front).
//
// Como ligar: crie o projeto gratuito em https://supabase.com, rode as
// migrações em supabase/migrations/ (001 + 002) e preencha VITE_SUPABASE_URL
// e VITE_SUPABASE_ANON_KEY (ver supabase/README.md). NUNCA invente URL ou
// chave — sem projeto real, o app fica na tela de configuração pendente.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** O back-end está configurado (URL + anon key presentes)? */
export function isSupabaseConfigured(): boolean {
  return Boolean(url && anonKey);
}

let client: SupabaseClient | null = null;

/** Cliente Supabase (null quando não configurado — o app mostra a tela de
 *  configuração pendente em vez de fingir que funciona). */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!client) {
    client = createClient(url as string, anonKey as string, {
      auth: {
        // Sessão persistente no aparelho (localStorage); sem cookies de auth
        // (sem CSRF por cookie — o token vai no header Authorization).
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

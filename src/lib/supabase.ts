// Cliente Supabase — o backend do Chico Aí (Postgres + Auth + Storage, free tier).
//
// SEGURANÇA: o cliente usa SÓ a anon key (VITE_SUPABASE_ANON_KEY), que é
// pública por desenho — a proteção real é o RLS em todas as tabelas. A
// service_role key NUNCA entra no cliente (nem em .env do front).
//
// Sem as variáveis configuradas, o app funciona em MODO LOCAL (Dexie, no
// aparelho) — o PWA nasce funcionando e migra para o Supabase quando o
// Manoel criar o projeto gratuito e configurar as variáveis (ver
// supabase/README.md). Nada quebra sem Supabase; nada de segredo no código.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export function isSupabaseConfigured(): boolean {
  return Boolean(url && anonKey);
}

let client: SupabaseClient | null = null;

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

/** Nome do modo de dados atual (para exibir no rodapé / admin). */
export function dataMode(): 'supabase' | 'local' {
  return isSupabaseConfigured() ? 'supabase' : 'local';
}

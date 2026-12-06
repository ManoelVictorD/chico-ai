// Fachada do repositório: o Chico Aí tem UM back-end — o Supabase
// (Postgres + RLS). Não existe modo local/offline: sem Supabase
// configurado o app mostra a tela de "configuração pendente" e nem
// chega a chamar o repositório (ver App.tsx). As telas chamam SEMPRE
// esta fachada — nunca o Supabase direto.

import { supabaseRepo } from './supabase-repo';
import type { DirectoryRepository } from './repository';

export function repo(): DirectoryRepository {
  return supabaseRepo;
}

export type { DirectoryRepository };

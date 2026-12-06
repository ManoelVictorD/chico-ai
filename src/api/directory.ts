// Fachada do repositório: escolhe o backend ativo e expõe uma única API
// para as telas. Local-first: sem Supabase configurado, tudo roda no
// IndexedDB do aparelho (offline, sem conta). Com Supabase configurado,
// o mesmo código usa o Postgres + RLS. As telas NUNCA sabem qual backend
// está ativo — só o modo ('local' | 'supabase'), exibido no rodapé.
// (A implementação antiga, só-Dexie, foi movida para src/api/local-repo.ts.)

import { isSupabaseConfigured } from '../lib/supabase';
import { localRepo } from './local-repo';
import type { DirectoryRepository } from './repository';
import { supabaseRepo } from './supabase-repo';

export function getRepository(): DirectoryRepository {
  return isSupabaseConfigured() ? supabaseRepo : localRepo;
}

export function repo(): DirectoryRepository {
  return getRepository();
}

export type { DirectoryRepository };

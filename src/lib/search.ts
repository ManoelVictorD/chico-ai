// Busca textual tolerante a erro de digitação (sem acento, caixa, ordem).
// Ex.: "farmacia" acha "Farmácia"; "pao" acha "Pão".

import type { Business, Category } from './types';

/** Minúsculas, sem acento, sem pontuação — para comparar busca com conteúdo. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function haystack(b: Business, categoryName: string): string {
  return normalize(
    [b.nome, categoryName, b.endereco ?? '', b.bairro ?? '', b.descricao ?? ''].join(' '),
  );
}

/** Todas as palavras da busca precisam aparecer (em qualquer campo). */
export function matchesQuery(b: Business, categoryName: string, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  const words = q.split(' ');
  const hay = haystack(b, categoryName);
  return words.every((w) => hay.includes(w));
}

export function searchBusinesses(
  businesses: Business[],
  categories: Category[],
  query: string,
): Business[] {
  const byId = new Map(categories.map((c) => [c.id, c.nome]));
  return businesses.filter((b) => matchesQuery(b, byId.get(b.categoria_id) ?? '', query));
}

export function filterByCategory(businesses: Business[], categoryId: string | null): Business[] {
  if (!categoryId) return businesses;
  return businesses.filter((b) => b.categoria_id === categoryId);
}

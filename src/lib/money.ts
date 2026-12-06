// Dinheiro em CENTAVOS inteiros — nunca float para R$ (regra da casa).

/** "45,90" | "45.90" | "R$ 45,90" -> 4590. Retorna null se inválido.
 *  O ponto sozinho é decimal ("12.50" = R$ 12,50); com vírgula junto, o
 *  ponto é milhar ("1.234,56" = R$ 1.234,56). Ponto com 3 casas e sem
 *  vírgula é milhar ("1.234" = R$ 1.234,00). */
export function parseReaisToCents(input: string): number | null {
  const cleaned = input
    .trim()
    .replace(/R\$\s?/g, '')
    .replace(/\s/g, '');
  let normalized: string;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // pt-BR completo: ponto é milhar, vírgula é decimal.
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  } else if (cleaned.includes('.')) {
    const parts = cleaned.split('.');
    // Um só ponto com 3 casas depois = milhar ("1.234"); senão, decimal.
    normalized = parts.length === 2 && parts[1].length === 3 ? parts.join('') : cleaned;
  } else {
    normalized = cleaned;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const value = Math.round(Number(normalized) * 100);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

/** 4590 -> "R$ 45,90". */
export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Soma o total de itens (preço congelado × quantidade). */
export function cartTotal(items: { preco_centavos: number; quantidade: number }[]): number {
  return items.reduce((sum, it) => sum + it.preco_centavos * it.quantidade, 0);
}

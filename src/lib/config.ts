// Configuração do app — um só lugar para trocar os contatos do admin e a
// monetização. NENHUM preço é definido pelo agente: a monetização nasce como
// "a_definir" e o Manoel decide o tipo e o valor quando quiser ligar a cobrança.

/** E.164 com + (só dígitos após o +). */
export const ADMIN_WHATSAPP = '+5511941321467';

/** Link wa.me para o admin, com mensagem pronta. */
export function adminWaLink(message: string): string {
  const digits = ADMIN_WHATSAPP.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export const APP_NAME = 'Chico Aí';
export const CITY_NAME = 'Francisco Dumont';
export const CITY_UF = 'MG';
export const CITY_CEP = '39387-000';
/** População de referência para dimensionar o mercado (Manoel, 06/12/2026).
 *  Censo 2022: 4.503; estimativa local atual: ~7.000. */
export const CITY_POPULATION = '~7.000 habitantes';
export const CITY_POPULATION_NOTE =
  'Censo 2022: 4.503 habitantes; estimativa local atual (Manoel): cerca de 7.000.';

/* ---------------- Monetização (configurável — o Manoel decide) ----------------
 * O app NÃO é gratuito: o Manoel cobra, mas BARATO. O mecanismo existe e é
 * configurável aqui; o tipo e o valor ficam a cargo dele (nada definido pelo
 * agente). Opções implementadas:
 * - 'a_definir': cobrança desligada (padrão inicial — o app funciona sem
 *   cobrar enquanto ele decide). Os registros de comissão ficam em 0.
 * - 'assinatura_mensal': o comerciante paga um valor mensal (valor_mensal_centavos)
 *   via Pix para o admin; o admin ativa o plano (plano_status/plano_ate).
 * - 'comissao_por_pedido': o app retém um percentual de cada pedido
 *   (comissao_percentual); o valor fica registrado no pedido para o acerto
 *   com o comerciante (o repasse é manual, via Pix, em v1).
 * Troque `tipo` e os valores abaixo quando o Manoel decidir. */
export type MonetizationType = 'a_definir' | 'assinatura_mensal' | 'comissao_por_pedido';

export interface MonetizationConfig {
  tipo: MonetizationType;
  /** Assinatura mensal em centavos (ex.: 1990 = R$ 19,90). Null = sem valor. */
  valor_mensal_centavos: number | null;
  /** Comissão por pedido em % (ex.: 5 = 5%). Null = sem comissão. */
  comissao_percentual: number | null;
  /** Chave Pix do admin para o comerciante pagar a assinatura. */
  pix_chave_admin: string | null;
}

export const MONETIZACAO: MonetizationConfig = {
  tipo: 'a_definir',
  valor_mensal_centavos: null,
  comissao_percentual: null,
  pix_chave_admin: null,
};

/** Comissão do app sobre um pedido, em centavos (0 fora do modo comissão). */
export function comissaoDoPedido(totalCentavos: number): number {
  if (MONETIZACAO.tipo !== 'comissao_por_pedido' || !MONETIZACAO.comissao_percentual) {
    return 0;
  }
  return Math.round((totalCentavos * MONETIZACAO.comissao_percentual) / 100);
}

/** Formata centavos em R$ (ex.: 4500 -> "R$ 45,00"). */
export function formatarReais(centavos: number): string {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

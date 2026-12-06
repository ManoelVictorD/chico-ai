// Validação dos formulários (zod). Sem CNPJ obrigatório — 89,6% dos
// autônomos de Francisco Dumont não têm CNPJ; exigir CNPJ excluiria a
// maioria do comércio real da cidade.

import { z } from 'zod';
import { CATEGORIES } from '../lib/types';

const categoryIds = CATEGORIES.map((c) => c.id) as [string, ...string[]];

/** Telefone brasileiro: aceita "(38) 99875-0466", "38998750466", "+5538998750466". */
const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .refine((d) => d.length === 0 || (d.length >= 10 && d.length <= 13), {
    message: 'Telefone inválido — use DDD + número, ex.: (38) 99875-0466',
  });

export const merchantRegistrationSchema = z
  .object({
    nome: z.string().trim().min(2, 'Informe o nome do negócio (mín. 2 letras).').max(80),
    categoria_id: z.enum(categoryIds, { message: 'Escolha uma categoria.' }),
    /** Tipo novo de negócio (marketplace aberto — qualquer comércio pode entrar). */
    categoria_sugerida: z.string().trim().max(60).optional().or(z.literal('')),
    descricao: z.string().trim().max(200, 'Descrição com no máximo 200 caracteres.').optional().or(z.literal('')),
    endereco: z.string().trim().max(120).optional().or(z.literal('')),
    bairro: z.string().trim().max(60).optional().or(z.literal('')),
    telefone: phoneSchema.optional().or(z.literal('')),
    whatsapp: phoneSchema.optional().or(z.literal('')),
    /** Chave Pix do comerciante (para receber por Pix — sem custo). */
    pix_chave: z.string().trim().max(120).optional().or(z.literal('')),
    pix_tipo: z
      .enum(['cpf', 'cnpj', 'telefone', 'email', 'aleatoria'])
      .optional()
      .or(z.literal('')),
    horario_texto: z.string().trim().max(120).optional().or(z.literal('')),
    nome_contato: z.string().trim().max(80).optional().or(z.literal('')),
  })
  .refine((d) => d.telefone || d.whatsapp, {
    message: 'Informe ao menos um contato: telefone ou WhatsApp.',
    path: ['whatsapp'],
  })
  .refine((d) => !d.pix_chave || d.pix_tipo, {
    message: 'Informe o tipo da chave Pix (CPF, CNPJ, telefone, e-mail ou aleatória).',
    path: ['pix_tipo'],
  })
  .refine((d) => d.categoria_id !== 'outros' || (d.categoria_sugerida ?? '').trim().length >= 2, {
    message: 'Informe o tipo do seu negócio (ex.: Açougue, Papelaria).',
    path: ['categoria_sugerida'],
  });

export type MerchantRegistrationInput = z.infer<typeof merchantRegistrationSchema>;

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD).')
  .refine((d) => d >= new Date().toISOString().slice(0, 10), {
    message: 'A validade da oferta não pode ser no passado.',
  });

export const offerSchema = z.object({
  titulo: z.string().trim().min(2, 'Título com no mínimo 2 letras.').max(80, 'Título com no máximo 80 caracteres.'),
  descricao: z.string().trim().max(200, 'Descrição com no máximo 200 caracteres.').optional().or(z.literal('')),
  valida_ate: dateSchema,
});

export type OfferInput = z.infer<typeof offerSchema>;

/** Produto do catálogo: preço em centavos inteiros (nunca float). */
export const productSchema = z.object({
  nome: z.string().trim().min(2, 'Nome do produto com no mínimo 2 letras.').max(80),
  descricao: z.string().trim().max(200, 'Descrição com no máximo 200 caracteres.').optional().or(z.literal('')),
  preco_centavos: z
    .number()
    .int('Preço inválido.')
    .min(0, 'Preço não pode ser negativo.')
    .max(100000000, 'Preço muito alto.'),
});

export type ProductInput = z.infer<typeof productSchema>;

export function formatPhoneE164(digits: string): string {
  // "38998750466" -> "+5538998750466"; já com DDI, só prefixa "+".
  if (digits.startsWith('55') && digits.length >= 12) return `+${digits}`;
  return `+55${digits}`;
}

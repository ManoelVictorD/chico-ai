// Validação dos formulários (zod). Sem CNPJ obrigatório — 89,6% dos
// autônomos de Francisco Dumont não têm CNPJ; exigir CNPJ excluiria a
// maioria do comércio real da cidade. O CNPJ é OPCIONAL no cadastro
// (quem tem, informa; quem não tem, cadastra igual — como no iFood, que
// aceita CPF para o parceiro pessoa física).
//
// Mercado Pago (cartão online): a chave pública do comerciante é pública
// por desenho; a taxa em % é definida pelo comerciante a partir da conta
// dele ("Seu negócio > Custos" no Mercado Pago — tabela publicada do
// Checkout, dez/2026: 4,98% na hora, 4,48% em 14 dias, 2,95% em 30 dias;
// a taxa que vale é a da conta). Se informar a public key, a taxa é
// obrigatória — sem taxa explícita, o cartão online fica indisponível.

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

/** CNPJ (opcional): só dígitos, 14 quando informado. */
const cnpjSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .refine((d) => d.length === 0 || d.length === 14, {
    message: 'CNPJ inválido — são 14 dígitos.',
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
    /** CNPJ opcional (quem tem, informa; quem não tem, cadastra igual). */
    cnpj: cnpjSchema.optional().or(z.literal('')),
    /** Foto do negócio (URL externa em v1; upload de foto é v2). */
    foto_url: z.string().trim().max(500).optional().or(z.literal('')),
    /** Entrega (iFood): o comércio entrega? Padrão: sim. */
    aceita_entrega: z.boolean().optional().default(true),
    /** Retirada no local? Padrão: sim. */
    aceita_retirada: z.boolean().optional().default(true),
    /** Taxa de entrega em centavos (0 = grátis / a combinar). */
    taxa_entrega_centavos: z.number().int().min(0).max(100000).optional().default(0),
    /** Pedido mínimo em centavos (0 = sem mínimo). */
    pedido_minimo_centavos: z.number().int().min(0).max(1000000).optional().default(0),
    /** Tempo médio de preparo em minutos (null = não informado). */
    tempo_preparo_min: z.number().int().min(1).max(1440).optional().nullable(),
    /** Chave pública do Mercado Pago (opcional — para cartão online). */
    mp_public_key: z.string().trim().max(120).optional().or(z.literal('')),
    /** Taxa do Mercado Pago em % — obrigatória se informar a public key. */
    mp_taxa_percentual: z.number().min(0).max(30).optional().nullable(),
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
  })
  .refine((d) => d.aceita_entrega || d.aceita_retirada, {
    message: 'Escolha ao menos uma forma de receber o pedido: entrega ou retirada.',
    path: ['aceita_retirada'],
  })
  .refine((d) => !d.mp_public_key || d.mp_taxa_percentual !== null && d.mp_taxa_percentual !== undefined, {
    message: 'Informe a taxa do Mercado Pago (%) — sem taxa explícita, o cartão online fica indisponível. Veja a taxa da sua conta em "Seu negócio > Custos".',
    path: ['mp_taxa_percentual'],
  });

export type MerchantRegistrationInput = z.infer<typeof merchantRegistrationSchema>;

/** Perfil do usuário (iFood): nome, telefone e endereço de entrega. */
export const profileSchema = z.object({
  nome: z.string().trim().min(2, 'Informe seu nome (mín. 2 letras).').max(80),
  telefone: phoneSchema.optional().or(z.literal('')),
  endereco: z.string().trim().max(120).optional().or(z.literal('')),
  endereco_complemento: z.string().trim().max(60).optional().or(z.literal('')),
  endereco_referencia: z.string().trim().max(120).optional().or(z.literal('')),
});

export type ProfileInput = z.infer<typeof profileSchema>;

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

/** Configuração de pagamentos/entrega do comerciante (painel). */
export const merchantSettingsSchema = z
  .object({
    pix_chave: z.string().trim().max(120).optional().or(z.literal('')),
    pix_tipo: z
      .enum(['cpf', 'cnpj', 'telefone', 'email', 'aleatoria'])
      .optional()
      .or(z.literal('')),
    aceita_entrega: z.boolean(),
    aceita_retirada: z.boolean(),
    taxa_entrega_centavos: z.number().int().min(0).max(100000),
    pedido_minimo_centavos: z.number().int().min(0).max(1000000),
    tempo_preparo_min: z.number().int().min(1).max(1440).optional().nullable(),
    mp_public_key: z.string().trim().max(120).optional().or(z.literal('')),
    mp_taxa_percentual: z.number().min(0).max(30).optional().nullable(),
    mp_ativo: z.boolean(),
  })
  .refine((d) => !d.pix_chave || d.pix_tipo, {
    message: 'Informe o tipo da chave Pix.',
    path: ['pix_tipo'],
  })
  .refine((d) => d.aceita_entrega || d.aceita_retirada, {
    message: 'Escolha ao menos uma forma de receber o pedido: entrega ou retirada.',
    path: ['aceita_retirada'],
  })
  .refine((d) => !d.mp_ativo || (d.mp_public_key && d.mp_taxa_percentual !== null && d.mp_taxa_percentual !== undefined), {
    message: 'Para ativar o cartão online, informe a chave pública e a taxa do Mercado Pago.',
    path: ['mp_taxa_percentual'],
  });

export type MerchantSettingsInput = z.infer<typeof merchantSettingsSchema>;

/** Cadastro de motoboy/entregador (modelo híbrido). Nasce 'pendente' —
 *  a aprovação é do admin (o app nunca se auto-aprova). O vínculo
 *  (business_id) só pode ser um comércio DO PRÓPRIO usuário — o
 *  repositório confere antes de gravar (o motoboy do pool deixa vazio). */
export const courierSchema = z.object({
  nome: z.string().trim().min(2, 'Informe seu nome (mín. 2 letras).').max(80),
  telefone: phoneSchema.optional().or(z.literal('')),
  veiculo: z.enum(['moto', 'bicicleta', 'carro', 'outro'], {
    message: 'Escolha o veículo.',
  }),
  placa: z.string().trim().max(10, 'Placa com no máximo 10 caracteres.').optional().or(z.literal('')),
  cnh: z.string().trim().max(20, 'CNH com no máximo 20 caracteres.').optional().or(z.literal('')),
  pix_chave: z.string().trim().max(120, 'Chave Pix com no máximo 120 caracteres.').optional().or(z.literal('')),
  business_id: z.string().trim().max(60).optional().or(z.literal('')),
});

export type CourierInput = z.infer<typeof courierSchema>;

export function formatPhoneE164(digits: string): string {
  // "38998750466" -> "+5538998750466"; já com DDI, só prefixa "+".
  if (digits.startsWith('55') && digits.length >= 12) return `+${digits}`;
  return `+55${digits}`;
}

// Repositório SUPABASE (Postgres + RLS) — o ÚNICO back-end do Chico Aí
// (free tier). Ativo sempre — o app é online e exige o Supabase.
// SEGURANÇA: o cliente usa SÓ a anon key; a proteção é o RLS (migrações
// 001_init.sql + 002_perfil_mercadopago.sql). O total do pedido é
// calculado no SERVIDOR (função place_order) — o cliente nunca define
// o total. A service_role key NUNCA entra aqui.

import { type Business, type BusinessEvent, type CategoryRecord, type MerchantRegistration } from '../lib/types';
import { formatPhoneE164, merchantRegistrationSchema, type MerchantRegistrationInput } from './validation';
import { slugify, toBusiness, toCategory } from './supabase-mappers';
import type { DirectoryRepository } from './repository';
import { SupabaseCouriersRepo } from './supabase-couriers';

export class SupabaseRepository extends SupabaseCouriersRepo implements DirectoryRepository {
  async submitMerchantRegistration(input: MerchantRegistrationInput): Promise<MerchantRegistration> {
    const parsed = merchantRegistrationSchema.parse(input);
    const { data: session } = await this.client().auth.getSession();
    // O cadastro de comerciante EXIGE conta (iFood): o comércio fica
    // vinculado ao usuário que cadastrou, para ele gerenciar depois.
    if (!session.session) {
      throw new Error('Crie sua conta (ou entre) antes de cadastrar o negócio — o comércio fica vinculado a ela.');
    }
    const id = `RG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const businessId = `FD-N${Date.now().toString(36)}`;
    let categoriaId = parsed.categoria_id;
    if (parsed.categoria_sugerida) {
      const slug = slugify(parsed.categoria_sugerida);
      const { data: existing } = await this.client()
        .from('categories')
        .select('id')
        .eq('id', slug)
        .maybeSingle();
      if (!existing) {
        await this.client().from('categories').insert({
          id: slug,
          nome: parsed.categoria_sugerida.trim(),
          icone: 'pin',
          ordem: 99,
        });
      }
      categoriaId = slug;
    }
    const ownerId = session.session.user.id;
    // A ORDEM importa: registrations.business_id referencia businesses(id)
    // (FK) — o comércio tem que existir ANTES do registro. Inserir o
    // registro primeiro quebra o cadastro inteiro (409, violação de FK) e
    // nenhum comércio é criado. O RLS exige owner_id = auth.uid() e
    // status='pendente' — o cadastro do comerciante nasce pendente.
    const { error: bizError } = await this.client().from('businesses').insert({
      id: businessId,
      owner_id: ownerId,
      nome: parsed.nome,
      categoria_id: categoriaId,
      descricao: parsed.descricao || null,
      endereco: parsed.endereco || null,
      bairro: parsed.bairro || null,
      cep: '39387-000',
      telefone: parsed.telefone ? formatPhoneE164(parsed.telefone) : null,
      whatsapp: parsed.whatsapp ? formatPhoneE164(parsed.whatsapp) : null,
      pix_chave: parsed.pix_chave || null,
      pix_tipo: parsed.pix_tipo || null,
      horario_original: parsed.horario_texto || null,
      foto_url: parsed.foto_url || null,
      verificado: false,
      status: 'pendente',
      plano_status: 'trial',
      fonte: 'cadastro do comerciante',
      observacao: `Cadastro via app (registro ${id}).`,
      cnpj: parsed.cnpj || null,
      aceita_entrega: parsed.aceita_entrega ?? true,
      aceita_retirada: parsed.aceita_retirada ?? true,
      taxa_entrega_centavos: parsed.taxa_entrega_centavos ?? 0,
      pedido_minimo_centavos: parsed.pedido_minimo_centavos ?? 0,
      tempo_preparo_min: parsed.tempo_preparo_min ?? null,
      mp_public_key: parsed.mp_public_key || null,
      mp_taxa_percentual: parsed.mp_taxa_percentual ?? null,
      mp_ativo: false,
    });
    if (bizError) throw new Error(`Falha ao enviar cadastro: ${bizError.message}`);
    const { data, error } = await this.client()
      .from('registrations')
      .insert({
        id,
        business_id: businessId,
        nome: parsed.nome,
        categoria_id: categoriaId,
        categoria_sugerida: parsed.categoria_sugerida || null,
        descricao: parsed.descricao || null,
        endereco: parsed.endereco || null,
        bairro: parsed.bairro || null,
        telefone: parsed.telefone ? formatPhoneE164(parsed.telefone) : null,
        whatsapp: parsed.whatsapp ? formatPhoneE164(parsed.whatsapp) : null,
        pix_chave: parsed.pix_chave || null,
        pix_tipo: parsed.pix_tipo || null,
        horario_texto: parsed.horario_texto || null,
        nome_contato: parsed.nome_contato || null,
        cnpj: parsed.cnpj || null,
        foto_url: parsed.foto_url || null,
        aceita_entrega: parsed.aceita_entrega ?? true,
        aceita_retirada: parsed.aceita_retirada ?? true,
        taxa_entrega_centavos: parsed.taxa_entrega_centavos ?? 0,
        pedido_minimo_centavos: parsed.pedido_minimo_centavos ?? 0,
        tempo_preparo_min: parsed.tempo_preparo_min ?? null,
        mp_public_key: parsed.mp_public_key || null,
        mp_taxa_percentual: parsed.mp_taxa_percentual ?? null,
        owner_id: ownerId,
        status: 'pendente',
      })
      .select()
      .single();
    if (error) {
      // O comércio já foi criado — remove para não deixar um comércio
      // órfão pendente sem registro vinculado.
      await this.client().from('businesses').delete().eq('id', businessId);
      throw new Error(`Falha ao enviar cadastro: ${error.message}`);
    }
    const row = data as Record<string, unknown>;
    return {
      id: row.id as string,
      business_id: row.business_id as string,
      nome: row.nome as string,
      categoria_id: row.categoria_id as string,
      categoria_sugerida: (row.categoria_sugerida as string | null) ?? null,
      descricao: (row.descricao as string | null) ?? null,
      endereco: (row.endereco as string | null) ?? null,
      bairro: (row.bairro as string | null) ?? null,
      telefone: (row.telefone as string | null) ?? null,
      whatsapp: (row.whatsapp as string | null) ?? null,
      pix_chave: (row.pix_chave as string | null) ?? null,
      pix_tipo: (row.pix_tipo as MerchantRegistration['pix_tipo']) ?? null,
      horario_texto: (row.horario_texto as string | null) ?? null,
      nome_contato: (row.nome_contato as string | null) ?? null,
      cnpj: (row.cnpj as string | null) ?? null,
      aceita_entrega: row.aceita_entrega !== false,
      aceita_retirada: row.aceita_retirada !== false,
      taxa_entrega_centavos: (row.taxa_entrega_centavos as number) ?? 0,
      pedido_minimo_centavos: (row.pedido_minimo_centavos as number) ?? 0,
      tempo_preparo_min: (row.tempo_preparo_min as number | null) ?? null,
      mp_public_key: (row.mp_public_key as string | null) ?? null,
      mp_taxa_percentual: (row.mp_taxa_percentual as number | null) ?? null,
      status: row.status as MerchantRegistration['status'],
      motivo_rejeicao: (row.motivo_rejeicao as string | null) ?? null,
      criado_em: row.created_at as string,
    };
  }


  async listPendingBusinesses(): Promise<Business[]> {
    const { data, error } = await this.client()
      .from('businesses')
      .select('*')
      .eq('status', 'pendente')
      .order('nome', { ascending: true });
    if (error) throw new Error(`Falha ao listar pendentes: ${error.message}`);
    return (data ?? []).map((r) => toBusiness(r as Record<string, unknown>));
  }

  async listPendingRegistrations(): Promise<MerchantRegistration[]> {
    const { data, error } = await this.client()
      .from('registrations')
      .select('*')
      .eq('status', 'pendente')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Falha ao listar cadastros: ${error.message}`);
    return (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: r.id as string,
        business_id: r.business_id as string,
        nome: r.nome as string,
        categoria_id: r.categoria_id as string,
        categoria_sugerida: (r.categoria_sugerida as string | null) ?? null,
        descricao: (r.descricao as string | null) ?? null,
        endereco: (r.endereco as string | null) ?? null,
        bairro: (r.bairro as string | null) ?? null,
        telefone: (r.telefone as string | null) ?? null,
        whatsapp: (r.whatsapp as string | null) ?? null,
        pix_chave: (r.pix_chave as string | null) ?? null,
        pix_tipo: (r.pix_tipo as MerchantRegistration['pix_tipo']) ?? null,
        horario_texto: (r.horario_texto as string | null) ?? null,
        nome_contato: (r.nome_contato as string | null) ?? null,
        cnpj: (r.cnpj as string | null) ?? null,
        aceita_entrega: r.aceita_entrega !== false,
        aceita_retirada: r.aceita_retirada !== false,
        taxa_entrega_centavos: (r.taxa_entrega_centavos as number) ?? 0,
        pedido_minimo_centavos: (r.pedido_minimo_centavos as number) ?? 0,
        tempo_preparo_min: (r.tempo_preparo_min as number | null) ?? null,
        mp_public_key: (r.mp_public_key as string | null) ?? null,
        mp_taxa_percentual: (r.mp_taxa_percentual as number | null) ?? null,
        status: r.status as MerchantRegistration['status'],
        motivo_rejeicao: (r.motivo_rejeicao as string | null) ?? null,
        criado_em: r.created_at as string,
      };
    });
  }

  async approveBusiness(id: string): Promise<void> {
    const { error } = await this.client()
      .from('businesses')
      .update({ status: 'ativo', verificado: true, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao aprovar: ${error.message}`);
  }

  async rejectBusiness(id: string, motivo: string): Promise<void> {
    const { error } = await this.client()
      .from('businesses')
      .update({ status: 'inativo', updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao rejeitar: ${error.message}`);
    await this.client()
      .from('registrations')
      .update({ status: 'rejeitado', motivo_rejeicao: motivo })
      .eq('business_id', id);
  }

  async updateBusiness(
    id: string,
    patch: Partial<
      Pick<
        Business,
        | 'nome'
        | 'descricao'
        | 'endereco'
        | 'bairro'
        | 'telefone'
        | 'whatsapp'
        | 'instagram'
        | 'facebook'
        | 'website'
        | 'categoria_id'
        | 'horario'
        | 'pix_chave'
        | 'pix_tipo'
        | 'foto_url'
        | 'cnpj'
        | 'aceita_entrega'
        | 'aceita_retirada'
        | 'taxa_entrega_centavos'
        | 'pedido_minimo_centavos'
        | 'tempo_preparo_min'
        | 'mp_public_key'
        | 'mp_taxa_percentual'
        | 'mp_ativo'
      >
    >,
  ): Promise<void> {
    const { error } = await this.client()
      .from('businesses')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao atualizar comércio: ${error.message}`);
  }

  async addCategory(nome: string, icone = 'pin'): Promise<CategoryRecord> {
    const id = slugify(nome);
    const { data, error } = await this.client()
      .from('categories')
      .upsert({ id, nome: nome.trim(), icone, ordem: 99 }, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw new Error(`Falha ao criar categoria: ${error.message}`);
    return toCategory(data as Record<string, unknown>);
  }

  async listEvents(): Promise<BusinessEvent[]> {
    const { data, error } = await this.client()
      .from('events')
      .select('*')
      .order('data', { ascending: true, nullsFirst: false });
    if (error) throw new Error(`Falha ao listar eventos: ${error.message}`);
    return (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: r.id as string,
        titulo: r.titulo as string,
        data_texto: r.data_texto as string,
        data: (r.data as string | null) ?? null,
        descricao: (r.descricao as string | null) ?? null,
        local: (r.local as string | null) ?? null,
        business_id: (r.business_id as string | null) ?? null,
      };
    });
  }

  async getStats(): Promise<{
    totalAtivos: number;
    totalPendentes: number;
    totalOfertasAtivas: number;
    totalFavoritos: number;
    totalCliquesWhatsapp: number;
    totalVisualizacoes: number;
    totalPedidos: number;
    totalComissoesCentavos: number;
    porCategoria: { categoria_id: string; total: number }[];
  }> {
    const client = this.client();
    const [ativosRes, pendentesRes, ofertasRes, pedidosRes, favRes] = await Promise.all([
      client.from('businesses').select('id, categoria_id, visualizacoes, cliques_whatsapp', { count: 'exact' }).eq('status', 'ativo'),
      client.from('businesses').select('id', { count: 'exact', head: true }).eq('status', 'pendente'),
      client.from('offers').select('id', { count: 'exact', head: true }).gte('valida_ate', new Date().toISOString().slice(0, 10)),
      client.from('orders').select('comissao_centavos'),
      client.from('favorites').select('business_id', { count: 'exact', head: true }),
    ]);
    const ativos = (ativosRes.data ?? []) as { categoria_id: string; visualizacoes: number; cliques_whatsapp: number }[];
    const pedidos = (pedidosRes.data ?? []) as { comissao_centavos: number }[];
    const porCategoriaMap = new Map<string, number>();
    for (const b of ativos) porCategoriaMap.set(b.categoria_id, (porCategoriaMap.get(b.categoria_id) ?? 0) + 1);
    return {
      totalAtivos: ativosRes.count ?? ativos.length,
      totalPendentes: pendentesRes.count ?? 0,
      totalOfertasAtivas: ofertasRes.count ?? 0,
      totalFavoritos: favRes.count ?? 0,
      totalCliquesWhatsapp: ativos.reduce((s, b) => s + (b.cliques_whatsapp ?? 0), 0),
      totalVisualizacoes: ativos.reduce((s, b) => s + (b.visualizacoes ?? 0), 0),
      totalPedidos: pedidos.length,
      totalComissoesCentavos: pedidos.reduce((s, o) => s + (o.comissao_centavos ?? 0), 0),
      porCategoria: [...porCategoriaMap.entries()].map(([categoria_id, total]) => ({ categoria_id, total })),
    };
  }
}

export const supabaseRepo = new SupabaseRepository();

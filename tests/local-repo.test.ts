// Testes do repositório local (Dexie/IndexedDB em memória) — o coração do
// marketplace: o total do pedido é calculado pelo repositório a partir dos
// preços do banco, NUNCA aceito do cliente.
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalRepository } from '../src/api/local-repo';
import { db, resetDatabase, seedIfEmpty } from '../src/db/db';
import type { Business } from '../src/lib/types';

function business(over: Partial<Business>): Business {
  return {
    id: 'FD-T1',
    nome: 'Padaria Teste',
    categoria_id: 'padaria_lanchonete',
    descricao: null,
    endereco: 'Av. Teste, 1',
    bairro: 'Centro',
    cep: '39387-000',
    latitude: null,
    longitude: null,
    place_id: null,
    telefone: '+55 38 99875-0466',
    whatsapp: '+55 38 99875-0466',
    instagram: null,
    facebook: null,
    website: null,
    pix_chave: '11941321467',
    pix_tipo: 'telefone',
    horario: null,
    horario_original: null,
    foto_url: null,
    verificado: true,
    status: 'ativo',
    plano_status: 'trial',
    plano_ate: null,
    fonte: 'teste',
    observacao: null,
    visualizacoes: 0,
    cliques_whatsapp: 0,
    criado_em: '2026-12-06T00:00:00.000Z',
    atualizado_em: '2026-12-06T00:00:00.000Z',
    ...over,
  };
}

describe('LocalRepository — marketplace', () => {
  const repo = new LocalRepository();

  beforeEach(async () => {
    await resetDatabase();
    await db.businesses.put(business({}));
    await db.businesses.put(business({ id: 'FD-T2', nome: 'Pizzaria Teste', categoria_id: 'restaurante_bar_pizzaria', pix_chave: null, pix_tipo: null }));
  });

  it('seedIfEmpty popula 37 comércios, 3 eventos e 10 categorias', async () => {
    await resetDatabase();
    const seeded = await seedIfEmpty();
    expect(seeded.businesses).toBe(37);
    expect(seeded.events).toBe(3);
    expect(seeded.categories).toBe(10);
    expect(await db.businesses.count()).toBe(37);
    // Idempotente: não duplica.
    const again = await seedIfEmpty();
    expect(again.businesses).toBe(0);
    expect(await db.businesses.count()).toBe(37);
  });

  it('placeOrder calcula o total pelo preço do banco — ignora o preço do cliente', async () => {
    const product = await repo.addProduct('FD-T1', { nome: 'Pão francês (kg)', precoCentavos: 1250 });
    // Cliente tenta pagar R$ 0,01 por unidade (preço adulterado no carrinho).
    const { order } = await repo.placeOrder({
      businessId: 'FD-T1',
      items: [
        {
          product_id: product.id,
          business_id: 'FD-T1',
          nome: 'Pão francês (kg)',
          preco_centavos: 1, // preço mentiroso do cliente
          quantidade: 2,
        },
      ],
      pagamento: 'dinheiro_entrega',
      nomeCliente: 'Maria',
      entrega: 'Retirada no local',
      observacao: null,
    });
    expect(order.total_centavos).toBe(2500); // 2 × R$ 12,50 do banco
    expect(order.itens[0].preco_centavos).toBe(1250);
    expect(order.status).toBe('enviado');
    expect(order.comissao_centavos).toBe(0); // monetização 'a_definir'
  });

  it('placeOrder gera o código Pix quando o comércio tem chave Pix', async () => {
    const product = await repo.addProduct('FD-T1', { nome: 'Bolo', precoCentavos: 4500 });
    const { order, pixCopiaCola } = await repo.placeOrder({
      businessId: 'FD-T1',
      items: [{ product_id: product.id, business_id: 'FD-T1', nome: 'Bolo', preco_centavos: 4500, quantidade: 1 }],
      pagamento: 'pix',
      nomeCliente: 'João',
      entrega: null,
      observacao: null,
    });
    expect(pixCopiaCola).toContain('br.gov.bcb.pix');
    expect(pixCopiaCola).toContain('45.00');
    expect(order.pix_copia_cola).toBe(pixCopiaCola);
  });

  it('placeOrder rejeita produto de outro comércio e produto indisponível', async () => {
    const product = await repo.addProduct('FD-T1', { nome: 'Pão', precoCentavos: 1000 });
    await expect(
      repo.placeOrder({
        businessId: 'FD-T2',
        items: [{ product_id: product.id, business_id: 'FD-T1', nome: 'Pão', preco_centavos: 1000, quantidade: 1 }],
        pagamento: 'pix',
        nomeCliente: null,
        entrega: null,
        observacao: null,
      }),
    ).rejects.toThrow('indisponível');
    await repo.updateProduct(product.id, { disponivel: false });
    await expect(
      repo.placeOrder({
        businessId: 'FD-T1',
        items: [{ product_id: product.id, business_id: 'FD-T1', nome: 'Pão', preco_centavos: 1000, quantidade: 1 }],
        pagamento: 'pix',
        nomeCliente: null,
        entrega: null,
        observacao: null,
      }),
    ).rejects.toThrow('indisponível');
  });

  it('cadastro de comerciante cria negócio pendente (sem CNPJ) e aprova', async () => {
    const reg = await repo.submitMerchantRegistration({
      nome: 'Açougue do Zé',
      categoria_id: 'servicos',
      descricao: 'Carnes',
      endereco: 'Av. Teste, 50',
      bairro: 'Centro',
      telefone: '',
      whatsapp: '(38) 99875-0466',
      horario_texto: 'seg–sáb 08:00–19:00',
      nome_contato: 'Zé',
    });
    expect(reg.status).toBe('pendente');
    const pending = await repo.listPendingBusinesses();
    expect(pending.some((b) => b.id === reg.business_id)).toBe(true);
    // Não aparece no diretório público antes de aprovar.
    expect((await repo.listActiveBusinesses()).some((b) => b.id === reg.business_id)).toBe(false);
    await repo.approveBusiness(reg.business_id);
    expect((await repo.listActiveBusinesses()).some((b) => b.id === reg.business_id)).toBe(true);
    // "Meus negócios" lembra o cadastro neste aparelho.
    expect((await repo.listMyBusinesses()).some((b) => b.id === reg.business_id)).toBe(true);
  });

  it('categoria sugerida cria a categoria nova', async () => {
    await repo.submitMerchantRegistration({
      nome: 'Papelaria Central',
      categoria_id: 'outros',
      categoria_sugerida: 'Papelaria',
      bairro: 'Centro',
      telefone: '',
      whatsapp: '(38) 99875-0466',
    });
    const cats = await repo.listCategories();
    expect(cats.some((c) => c.id === 'papelaria')).toBe(true);
  });

  it('favoritos e métricas funcionam no modo local', async () => {
    expect(await repo.isFavorite('FD-T1')).toBe(false);
    expect(await repo.toggleFavorite('FD-T1')).toBe(true);
    expect(await repo.isFavorite('FD-T1')).toBe(true);
    const stats = await repo.getStats();
    expect(stats.totalAtivos).toBe(2);
    expect(stats.totalFavoritos).toBe(1);
  });
});

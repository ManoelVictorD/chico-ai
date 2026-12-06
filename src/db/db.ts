// Banco local (IndexedDB via Dexie) — o app é local-first: todos os dados
// ficam no aparelho, sem servidor e sem conta (v1). O diretório nasce do
// seed (levantamento 06/12/2026) e cresce com os cadastros aprovados.
// Quando o Supabase estiver configurado, este banco vira o cache offline
// (o repositório ativo passa a ser o Supabase — ver src/api/repository.ts).

import Dexie, { type Table } from 'dexie';
import type {
  Business,
  BusinessEvent,
  CategoryRecord,
  Favorite,
  MerchantRegistration,
  Offer,
  Order,
  Product,
} from '../lib/types';
import { CATEGORIES } from '../lib/types';
import { SEED_BUSINESSES } from '../data/seed';
import { SEED_EVENTS } from '../data/seed-events';

export class ChicoAiDB extends Dexie {
  businesses!: Table<Business, string>;
  offers!: Table<Offer, string>;
  favorites!: Table<Favorite, string>;
  events!: Table<BusinessEvent, string>;
  registrations!: Table<MerchantRegistration, string>;
  products!: Table<Product, string>;
  orders!: Table<Order, string>;
  categories!: Table<CategoryRecord, string>;

  constructor() {
    super('chico-ai');
    this.version(1).stores({
      businesses: 'id, categoria_id, status',
      offers: 'id, business_id, valida_ate',
      favorites: 'business_id',
      events: 'id, data',
      registrations: 'id, status',
    });
    // v2: marketplace — catálogo de produtos, pedidos e categorias abertas.
    this.version(2).stores({
      businesses: 'id, categoria_id, status',
      offers: 'id, business_id, valida_ate',
      favorites: 'business_id',
      events: 'id, data',
      registrations: 'id, status',
      products: 'id, business_id, disponivel',
      orders: 'id, business_id, customer_id, status',
      categories: 'id, ordem',
    });
    // v3: índice business_id em registrations (aprovar/rejeitar busca o
    // cadastro pelo comércio — sem o índice o Dexie rejeita a consulta).
    this.version(3).stores({
      businesses: 'id, categoria_id, status',
      offers: 'id, business_id, valida_ate',
      favorites: 'business_id',
      events: 'id, data',
      registrations: 'id, business_id, status',
      products: 'id, business_id, disponivel',
      orders: 'id, business_id, customer_id, status',
      categories: 'id, ordem',
    });
  }
}

export const db = new ChicoAiDB();

function toBusiness(seed: (typeof SEED_BUSINESSES)[number]): Business {
  const now = new Date().toISOString();
  return {
    ...seed,
    visualizacoes: 0,
    cliques_whatsapp: 0,
    criado_em: now,
    atualizado_em: now,
  };
}

/** Popula o banco na primeira abertura (só se estiver vazio). Idempotente:
 *  nunca apaga nem duplica o que o usuário já cadastrou. */
export async function seedIfEmpty(): Promise<{ businesses: number; events: number; categories: number }> {
  const businessCount = await db.businesses.count();
  const eventCount = await db.events.count();
  const categoryCount = await db.categories.count();
  let seededBusinesses = 0;
  let seededEvents = 0;
  let seededCategories = 0;
  if (businessCount === 0) {
    await db.businesses.bulkPut(SEED_BUSINESSES.map(toBusiness));
    seededBusinesses = SEED_BUSINESSES.length;
  }
  if (eventCount === 0) {
    await db.events.bulkPut(SEED_EVENTS);
    seededEvents = SEED_EVENTS.length;
  }
  if (categoryCount === 0) {
    await db.categories.bulkPut(
      CATEGORIES.map((c) => ({ id: c.id, nome: c.nome, icone: c.icone, ordem: c.ordem })),
    );
    seededCategories = CATEGORIES.length;
  }
  return { businesses: seededBusinesses, events: seededEvents, categories: seededCategories };
}

/** Limpa o banco (usado em testes e na opção "redefinir dados" do admin). */
export async function resetDatabase(): Promise<void> {
  await db.transaction(
    'rw',
    [db.businesses, db.offers, db.favorites, db.events, db.registrations, db.products, db.orders, db.categories],
    async () => {
      await db.businesses.clear();
      await db.offers.clear();
      await db.favorites.clear();
      await db.events.clear();
      await db.registrations.clear();
      await db.products.clear();
      await db.orders.clear();
      await db.categories.clear();
    },
  );
}

// Painel do comerciante — gerenciar o próprio negócio: produtos do
// catálogo, ofertas, pedidos recebidos (mudar status) e pagamentos e
// entrega (Pix, Mercado Pago, taxa de entrega, pedido mínimo).
// Mostra os negócios cujo owner_id é o usuário logado (é preciso entrar
// com a conta — o comércio é vinculado à conta no cadastro).

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import { formatCents } from '../lib/money';
import { type Business, type Complaint, type Coupon, type Courier, type Delivery, type Offer, type Order, type OrderStatus, type Product, type Promotion } from '../lib/types';
import { EmptyState, SectionTitle } from '../components/ui';
import { OfferEditor, ProductEditor, PromotionEditor } from './merchant/catalogo';
import { CourierManager, OrderList } from './merchant/pedidos';
import { PaymentSettingsEditor } from './merchant/pagamentos';
import { ComplaintsTab, CouponsTab } from './merchant/reclamacoes';

export function MerchantPanelView({
  businesses,
  onOpenBusiness,
  onGoToRegister,
  onGoToAccount,
  needsLogin,
  onBusinessChanged,
}: {
  businesses: Business[];
  onOpenBusiness: (id: string) => void;
  onGoToRegister: () => void;
  onGoToAccount: () => void;
  needsLogin: boolean;
  onBusinessChanged: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Deriva durante o render (nunca setState em efeito): se o id selecionado
  // sumiu da lista, cai para o primeiro negócio.
  const selected = businesses.find((b) => b.id === selectedId) ?? businesses[0] ?? null;

  if (needsLogin) {
    return (
      <>
        <SectionTitle title="Painel do comerciante" sub="Gerencie seu catálogo, ofertas e pedidos" />
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>
            Para gerenciar seu negócio neste aparelho, entre com a sua conta (a conta
            é vinculada ao comércio no cadastro).
          </p>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToAccount}>
            Entrar com minha conta
          </button>
        </div>
      </>
    );
  }

  if (businesses.length === 0) {
    return (
      <>
        <SectionTitle title="Painel do comerciante" sub="Gerencie seu catálogo, ofertas e pedidos" />
        <div style={{ marginTop: 12 }}>
          <EmptyState
            title="Nenhum negócio vinculado a esta conta."
            text="Cadastre seu negócio (leva 2 minutos, sem CNPJ) e ele aparece aqui depois da aprovação do admin."
          />
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToRegister}>
            Cadastrar meu negócio
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <SectionTitle title="Painel do comerciante" sub="Gerencie seu catálogo, ofertas e pedidos" />
      {businesses.length > 1 ? (
        <label className="form" style={{ marginTop: 12 }}>
          <span style={{ fontWeight: 700 }}>Negócio</span>
          <select value={selected?.id ?? ''} onChange={(e) => setSelectedId(e.target.value)}>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nome} ({b.status === 'ativo' ? 'ativo' : b.status})
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {selected ? (
        <MerchantBusinessPanel key={selected.id} business={selected} onOpenBusiness={onOpenBusiness} onBusinessChanged={onBusinessChanged} />
      ) : null}
    </>
  );
}

function MerchantBusinessPanel({
  business,
  onOpenBusiness,
  onBusinessChanged,
}: {
  business: Business;
  onOpenBusiness: (id: string) => void;
  onBusinessChanged: () => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'produtos' | 'pedidos' | 'ofertas' | 'promocoes' | 'reclamacoes' | 'cupons' | 'pagamentos' | 'entregadores'>('produtos');

  // Resumo do dia (§9.11): pedidos de hoje e faturamento do dia,
  // excluindo cancelados e reembolsados. Datas no fuso de Francisco
  // Dumont (America/Sao_Paulo).
  const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const pedidosHoje = orders.filter(
    (o) => new Date(o.criado_em).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) === hojeISO,
  );
  const faturamentoHoje = pedidosHoje
    .filter((o) => o.status !== 'cancelado' && o.status !== 'reembolsado')
    .reduce((acc, o) => acc + o.total_centavos, 0);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [ps, os, ofs, cs, ds, prs, cps, cpn] = await Promise.all([
        repo().listProductsOfBusiness(business.id, false),
        repo().listOrdersOfBusiness(business.id),
        repo().listOffersOfBusiness(business.id),
        repo().listCouriersOfBusiness(business.id),
        repo().listDeliveriesOfBusiness(business.id),
        repo().listPromotionsOfBusiness(business.id),
        repo().listComplaintsOfBusiness(business.id),
        repo().listCouponsOfBusiness(business.id),
      ]);
      setProducts(ps);
      setOrders(os);
      setOffers(ofs);
      setCouriers(cs);
      setDeliveries(ds);
      setPromotions(prs);
      setComplaints(cps);
      setCoupons(cpn);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o painel.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id]);

  async function handleStatus(orderId: string, status: OrderStatus) {
    try {
      await repo().updateOrderStatus(orderId, status);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o pedido.');
    }
  }

  return (
    <>
      <div className="summary-card" style={{ marginTop: 12 }}>
        <p className="name">{business.nome}</p>
        <p className="status-line">
          Status: {business.status === 'ativo' ? 'ativo (no ar)' : business.status === 'pendente' ? 'aguardando aprovação do admin' : business.status}
          {business.pix_chave ? ' · Pix cadastrado' : ' · sem chave Pix (cadastre para receber por Pix)'}
          {business.mp_ativo && business.mp_public_key ? ' · cartão online ativo' : ' · cartão online inativo'}
        </p>
        <div className="stats">
          <div>
            <div className="stat-num">{pedidosHoje.length}</div>
            <div className="stat-label">Pedidos hoje</div>
          </div>
          <div>
            <div className="stat-num">{formatCents(faturamentoHoje)}</div>
            <div className="stat-label">Faturamento hoje</div>
          </div>
        </div>
        <button type="button" className="btn btn-tonal btn-block" style={{ marginTop: 16 }} onClick={() => onOpenBusiness(business.id)}>
          Ver como o cliente vê
        </button>
      </div>

      <div className="tabs" style={{ marginTop: 12 }} role="tablist" aria-label="Seções do painel">
        {(['produtos', 'pedidos', 'ofertas', 'promocoes', 'reclamacoes', 'cupons', 'pagamentos', 'entregadores'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className="tab"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t === 'produtos'
              ? `Produtos (${products.length})`
              : t === 'pedidos'
                ? `Pedidos (${orders.length})`
                : t === 'ofertas'
                  ? `Ofertas (${offers.length})`
                  : t === 'promocoes'
                    ? `Promoções (${promotions.length})`
                    : t === 'reclamacoes'
                      ? `Reclamações (${complaints.filter((c) => c.status !== 'resolvida').length})`
                      : t === 'cupons'
                        ? `Cupons (${coupons.length})`
                        : t === 'entregadores'
                          ? `Entregadores (${couriers.length})`
                          : 'Pagamentos e entrega'}
          </button>
        ))}
      </div>

      {error ? <p className="form-error" style={{ marginTop: 12 }}>{error}</p> : null}
      {loading ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      ) : tab === 'produtos' ? (
        <ProductEditor business={business} products={products} onChanged={refresh} />
      ) : tab === 'pedidos' ? (
        <OrderList
          businessId={business.id}
          orders={orders}
          couriers={couriers}
          deliveries={deliveries}
          onStatus={handleStatus}
          onDeliveryChanged={refresh}
          onError={setError}
        />
      ) : tab === 'ofertas' ? (
        <OfferEditor business={business} offers={offers} onChanged={refresh} />
      ) : tab === 'promocoes' ? (
        <PromotionEditor business={business} products={products} promotions={promotions} onChanged={refresh} />
      ) : tab === 'reclamacoes' ? (
        <ComplaintsTab business={business} complaints={complaints} coupons={coupons} orders={orders} onChanged={refresh} />
      ) : tab === 'cupons' ? (
        <CouponsTab coupons={coupons} orders={orders} />
      ) : tab === 'entregadores' ? (
        <CourierManager business={business} couriers={couriers} />
      ) : (
        <PaymentSettingsEditor business={business} onSaved={onBusinessChanged} />
      )}
    </>
  );
}

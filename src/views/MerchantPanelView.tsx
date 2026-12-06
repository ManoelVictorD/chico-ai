// Painel do comerciante — gerenciar o próprio negócio: produtos do
// catálogo, ofertas, pedidos recebidos (mudar status) e pagamentos e
// entrega (Pix, Mercado Pago, taxa de entrega, pedido mínimo).
// Mostra os negócios cujo owner_id é o usuário logado (é preciso entrar
// com a conta — o comércio é vinculado à conta no cadastro).

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import { formatCents, parseReaisToCents } from '../lib/money';
import {
  COURIER_STATUS_LABELS,
  COURIER_VEHICLE_LABELS,
  DELIVERY_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  type Business,
  type Courier,
  type Delivery,
  type Offer,
  type Order,
  type OrderStatus,
  type Product,
} from '../lib/types';
import { merchantSettingsSchema, offerSchema } from '../api/validation';
import { mpCheckoutDisponivel } from '../lib/mercadopago';
import { EmptyState, SectionTitle } from '../components/ui';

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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'produtos' | 'pedidos' | 'ofertas' | 'pagamentos' | 'entregadores'>('produtos');

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [ps, os, ofs, cs, ds] = await Promise.all([
        repo().listProductsOfBusiness(business.id, false),
        repo().listOrdersOfBusiness(business.id),
        repo().listOffersOfBusiness(business.id),
        repo().listCouriersOfBusiness(business.id),
        repo().listDeliveriesOfBusiness(business.id),
      ]);
      setProducts(ps);
      setOrders(os);
      setOffers(ofs);
      setCouriers(cs);
      setDeliveries(ds);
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
      <div className="card" style={{ marginTop: 12 }}>
        <strong>{business.nome}</strong>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          Status: {business.status === 'ativo' ? 'ativo (no ar)' : business.status === 'pendente' ? 'aguardando aprovação do admin' : business.status}
          {business.pix_chave ? ' · Pix cadastrado' : ' · sem chave Pix (cadastre para receber por Pix)'}
          {business.mp_ativo && business.mp_public_key ? ' · cartão online ativo' : ' · cartão online inativo'}
        </p>
        <button type="button" className="btn btn-outline btn-block" style={{ marginTop: 10 }} onClick={() => onOpenBusiness(business.id)}>
          Ver como o cliente vê
        </button>
      </div>

      <div className="chip-row" style={{ marginTop: 12 }} role="tablist" aria-label="Seções do painel">
        {(['produtos', 'pedidos', 'ofertas', 'pagamentos', 'entregadores'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className="chip"
            role="tab"
            aria-selected={tab === t}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t === 'produtos'
              ? `Produtos (${products.length})`
              : t === 'pedidos'
                ? `Pedidos (${orders.length})`
                : t === 'ofertas'
                  ? `Ofertas (${offers.length})`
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
      ) : tab === 'entregadores' ? (
        <CourierManager business={business} couriers={couriers} />
      ) : (
        <PaymentSettingsEditor business={business} onSaved={onBusinessChanged} />
      )}
    </>
  );
}

function ProductEditor({
  business,
  products,
  onChanged,
}: {
  business: Business;
  products: Product[];
  onChanged: () => void;
}) {
  const [nome, setNome] = useState('');
  const [preco, setPreco] = useState('');
  const [descricao, setDescricao] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cents = parseReaisToCents(preco);
    if (cents === null) {
      setError('Informe o preço (ex.: 12,50).');
      return;
    }
    setSaving(true);
    try {
      await repo().addProduct(business.id, { nome, descricao, precoCentavos: cents });
      setNome('');
      setPreco('');
      setDescricao('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível adicionar o produto.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(p: Product) {
    try {
      await repo().updateProduct(p.id, { disponivel: !p.disponivel });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o produto.');
    }
  }

  async function handleDelete(p: Product) {
    if (!window.confirm(`Remover “${p.nome}” do catálogo?`)) return;
    try {
      await repo().deleteProduct(p.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover o produto.');
    }
  }

  return (
    <>
      <form className="form" onSubmit={handleAdd} noValidate style={{ marginTop: 12 }}>
        {error ? <p className="form-error">{error}</p> : null}
        <label htmlFor="p-nome">Nome do produto *</label>
        <input id="p-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Pão francês (kg)" maxLength={80} />
        <label htmlFor="p-preco">Preço (R$) *</label>
        <input id="p-preco" value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="Ex.: 12,50" inputMode="decimal" />
        <label htmlFor="p-desc">Descrição (opcional)</label>
        <input id="p-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Fresquinho, sai do forno às 5h" maxLength={200} />
        <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }} disabled={saving}>
          {saving ? 'Adicionando…' : 'Adicionar ao catálogo'}
        </button>
      </form>
      <div style={{ marginTop: 12 }}>
        {products.length === 0 ? (
          <EmptyState title="Catálogo vazio." text="Adicione o primeiro produto acima — ele aparece na página do seu comércio." />
        ) : (
          products.map((p) => (
            <div key={p.id} className="card product-row">
              <div className="product-info">
                <strong>{p.nome}</strong>
                <span className="product-price">{formatCents(p.preco_centavos)}</span>
                <span className={`badge ${p.disponivel ? 'badge-open' : 'badge-closed'}`}>
                  {p.disponivel ? 'À venda' : 'Pausado'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-ghost" onClick={() => void handleToggle(p)}>
                  {p.disponivel ? 'Pausar' : 'Ativar'}
                </button>
                <button type="button" className="btn btn-danger" onClick={() => void handleDelete(p)}>
                  Remover
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

/** Entregadores do comércio (aba do painel): quem entrega por ele, com
 *  status e disponibilidade. O vínculo é feito assim: o motoboy se
 *  cadastra no app ("Quero entregar") — no pool, ou como próprio se for
 *  dono do comércio — e o ADMIN vincula um motoboy do pool ao comércio
 *  (só o admin muda o vínculo, por segurança). O comerciante NÃO cadastra
 *  o motoboy direto: o cadastro é do próprio motoboy, com a conta dele. */
function CourierManager({
  business,
  couriers,
}: {
  business: Business;
  couriers: Courier[];
}) {
  return (
    <div style={{ marginTop: 12 }}>
      <p className="meta" style={{ margin: '0 0 12px' }}>
        Quem entrega os pedidos de {business.nome}: o entregador próprio
        (seu) ou um motoboy do pool. O motoboy se cadastra no app em
        “Quero entregar” — no pool, ou como próprio se for dono do comércio.
        Para vincular um motoboy do pool ao seu comércio, peça ao
        administrador: só ele muda o vínculo (segurança — ninguém se
        vincula a um comércio sozinho).
      </p>
      {couriers.length === 0 ? (
        <EmptyState
          title="Nenhum entregador vinculado ainda."
          text="Quando um motoboy se cadastrar e for vinculado ao seu comércio, ele aparece aqui — e você pode escolhê-lo na hora de enviar cada pedido."
        />
      ) : (
        couriers.map((c) => (
          <div key={c.id} className="card product-row">
            <div className="product-info">
              <strong>{c.nome}</strong>
              <span className="product-price">
                {c.veiculo ? COURIER_VEHICLE_LABELS[c.veiculo] : 'Veículo não informado'}
                {c.placa ? ` · ${c.placa}` : ''}
              </span>
              <span className={`badge ${c.status === 'aprovado' ? 'badge-open' : 'badge-closed'}`}>
                {COURIER_STATUS_LABELS[c.status]}
                {c.status === 'aprovado' ? (c.disponivel ? ' · disponível' : ' · indisponível') : ''}
              </span>
            </div>
            {c.telefone ? <span className="meta">{c.telefone}</span> : null}
          </div>
        ))
      )}
    </div>
  );
}

function OrderList({
  businessId,
  orders,
  couriers,
  deliveries,
  onStatus,
  onDeliveryChanged,
  onError,
}: {
  businessId: string;
  orders: Order[];
  couriers: Courier[];
  deliveries: Delivery[];
  onStatus: (orderId: string, status: OrderStatus) => void;
  onDeliveryChanged: () => void;
  onError: (msg: string | null) => void;
}) {
  const nextStatus: Record<OrderStatus, OrderStatus | null> = {
    enviado: 'confirmado',
    confirmado: 'preparando',
    preparando: 'a_caminho',
    a_caminho: 'entregue',
    entregue: null,
    cancelado: null,
    // Em disputa / problema na entrega: o pedido não avança pelo fluxo normal
    // — primeiro resolve-se a reclamação (o comerciante decide) ou o problema.
    em_disputa: null,
    problema_na_entrega: null,
    // Reembolsado é estado final (a devolução consensual já foi executada).
    reembolsado: null,
  };
  if (orders.length === 0) {
    return (
      <div style={{ marginTop: 12 }}>
        <EmptyState title="Nenhum pedido ainda." text="Os pedidos dos clientes aparecem aqui — e você muda o status a cada etapa." />
      </div>
    );
  }
  const deliveryByOrder = new Map(deliveries.map((d) => [d.order_id, d]));
  const courierById = new Map(couriers.map((c) => [c.id, c]));
  const ownApproved = couriers.filter((c) => c.status === 'aprovado');

  return (
    <div style={{ marginTop: 12 }}>
      {orders.map((o) => {
        const delivery = deliveryByOrder.get(o.id);
        const canChooseDelivery = o.status === 'confirmado' || o.status === 'preparando';
        return (
          <article key={o.id} className="card" aria-label={`Pedido ${o.id}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <strong>{o.id}</strong>
              <span className={`badge ${o.status === 'cancelado' ? 'badge-closed' : 'badge-open'}`}>
                {ORDER_STATUS_LABELS[o.status]}
              </span>
            </div>
            <p className="meta" style={{ margin: '6px 0 0' }}>
              {o.nome_cliente ?? 'Cliente sem nome'} · {PAYMENT_METHOD_LABELS[o.pagamento]} ·{' '}
              {new Date(o.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
            </p>
            <ul style={{ margin: '10px 0 0', paddingLeft: 18 }}>
              {o.itens.map((it) => (
                <li key={it.product_id}>
                  {it.quantidade}× {it.nome} — {formatCents(it.preco_centavos * it.quantidade)}
                </li>
              ))}
            </ul>
            <p style={{ margin: '10px 0 0' }}>
              Total: <strong>{formatCents(o.total_centavos)}</strong>
              {o.comissao_centavos > 0 ? ` · comissão do app: ${formatCents(o.comissao_centavos)}` : ''}
            </p>
            {o.entrega ? <p className="meta" style={{ margin: '4px 0 0' }}>{o.entrega}</p> : null}
            {o.observacao ? <p className="meta" style={{ margin: '4px 0 0' }}>Obs.: {o.observacao}</p> : null}
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              {nextStatus[o.status] ? (
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => onStatus(o.id, nextStatus[o.status] as OrderStatus)}>
                  Avançar: {ORDER_STATUS_LABELS[nextStatus[o.status] as OrderStatus]}
                </button>
              ) : null}
              {o.status !== 'cancelado' && o.status !== 'entregue' ? (
                <button type="button" className="btn btn-danger" onClick={() => onStatus(o.id, 'cancelado')}>
                  Cancelar
                </button>
              ) : null}
            </div>
            <DeliveryChoice
              order={o}
              businessId={businessId}
              delivery={delivery ?? null}
              couriers={ownApproved}
              courierById={courierById}
              canChoose={canChooseDelivery}
              onChanged={onDeliveryChanged}
              onError={onError}
            />
          </article>
        );
      })}
    </div>
  );
}

/** Escolha da entrega, por pedido (modelo híbrido): o comerciante decide
 *  se manda com o entregador próprio dele (já nasce 'aceita') ou se
 *  solicita um motoboy do pool (o pedido fica disponível e um motoboy
 *  aprovado aceita — ele é avisado por notificação). Depois de criada,
 *  a entrega mostra tipo, status e quem entrega. */
function DeliveryChoice({
  order,
  businessId,
  delivery,
  couriers,
  courierById,
  canChoose,
  onChanged,
  onError,
}: {
  order: Order;
  businessId: string;
  delivery: Delivery | null;
  couriers: Courier[];
  courierById: Map<string, Courier>;
  canChoose: boolean;
  onChanged: () => void;
  onError: (msg: string | null) => void;
}) {
  const [selectedCourier, setSelectedCourier] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleCreate(tipo: 'proprio' | 'pool') {
    onError(null);
    if (tipo === 'proprio' && !selectedCourier) {
      onError('Escolha o entregador próprio para esta entrega.');
      return;
    }
    setSaving(true);
    try {
      await repo().createDelivery(order.id, businessId, tipo, tipo === 'proprio' ? selectedCourier : null);
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Não foi possível criar a entrega.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel() {
    onError(null);
    setSaving(true);
    try {
      await repo().cancelDelivery(delivery?.id ?? '');
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Não foi possível cancelar a entrega.');
    } finally {
      setSaving(false);
    }
  }

  if (delivery) {
    const courier = delivery.courier_id ? courierById.get(delivery.courier_id) : undefined;
    return (
      <div style={{ marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <p style={{ margin: 0 }}>
          Entrega: <strong>{delivery.tipo === 'pool' ? 'Motoboy do pool' : 'Entregador próprio'}</strong>
          {' · '}
          <span className={`badge ${delivery.status === 'cancelado' ? 'badge-closed' : 'badge-open'}`}>
            {DELIVERY_STATUS_LABELS[delivery.status]}
          </span>
        </p>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          {courier ? `Entregador: ${courier.nome}${courier.telefone ? ` (${courier.telefone})` : ''}` : 'Nenhum motoboy aceitou ainda — os motoboys do pool foram avisados.'}
        </p>
        {delivery.status === 'aguardando_entregador' ? (
          <button type="button" className="btn btn-ghost" style={{ marginTop: 8 }} disabled={saving} onClick={() => void handleCancel()}>
            Cancelar solicitação do pool
          </button>
        ) : null}
      </div>
    );
  }

  if (!canChoose) return null;

  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      <p style={{ margin: '0 0 8px' }}>
        <strong>Quem entrega este pedido?</strong>
      </p>
      {couriers.length > 0 ? (
        <label className="form" style={{ marginBottom: 8 }}>
          <span style={{ fontWeight: 700 }}>Entregador próprio</span>
          <select value={selectedCourier} onChange={(e) => setSelectedCourier(e.target.value)}>
            <option value="">Escolha o entregador…</option>
            {couriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
                {c.veiculo ? ` — ${COURIER_VEHICLE_LABELS[c.veiculo]}` : ''}
                {c.disponivel ? '' : ' (indisponível agora)'}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="meta" style={{ margin: '0 0 8px' }}>
          Você ainda não tem entregador próprio vinculado — vincule um
          motoboy na aba Entregadores, ou use o pool abaixo.
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary"
          style={{ flex: 1 }}
          disabled={saving || !selectedCourier}
          onClick={() => void handleCreate('proprio')}
        >
          Usar entregador próprio
        </button>
        <button type="button" className="btn btn-outline" style={{ flex: 1 }} disabled={saving} onClick={() => void handleCreate('pool')}>
          Solicitar motoboy do pool
        </button>
      </div>
      <p className="meta" style={{ margin: '8px 0 0' }}>
        No pool, o pedido fica disponível e um motoboy aprovado e disponível
        aceita — ele é avisado por notificação. O cliente acompanha tudo no
        rastreamento.
      </p>
    </div>
  );
}

/** Pagamentos e entrega do comércio (painel do comerciante):
 *  chave Pix, entrega/retirada, taxa de entrega, pedido mínimo, tempo de
 *  preparo e Mercado Pago (chave pública + taxa + ativo). O access token
 *  do Mercado Pago (segredo) NUNCA aparece aqui: ele fica no Vault do
 *  Supabase e só o admin configura — aqui só aparece se já está
 *  configurado. */
function PaymentSettingsEditor({
  business,
  onSaved,
}: {
  business: Business;
  onSaved: () => void;
}) {
  const [pixChave, setPixChave] = useState(business.pix_chave ?? '');
  const [pixTipo, setPixTipo] = useState(business.pix_tipo ?? '');
  const [aceitaEntrega, setAceitaEntrega] = useState(business.aceita_entrega);
  const [aceitaRetirada, setAceitaRetirada] = useState(business.aceita_retirada);
  const [taxaEntrega, setTaxaEntrega] = useState(
    business.taxa_entrega_centavos > 0 ? (business.taxa_entrega_centavos / 100).toFixed(2).replace('.', ',') : '',
  );
  const [pedidoMinimo, setPedidoMinimo] = useState(
    business.pedido_minimo_centavos > 0 ? (business.pedido_minimo_centavos / 100).toFixed(2).replace('.', ',') : '',
  );
  const [tempoPreparo, setTempoPreparo] = useState(business.tempo_preparo_min ? String(business.tempo_preparo_min) : '');
  const [mpPublicKey, setMpPublicKey] = useState(business.mp_public_key ?? '');
  const [mpTaxa, setMpTaxa] = useState(business.mp_taxa_percentual !== null ? String(business.mp_taxa_percentual).replace('.', ',') : '');
  const [mpAtivo, setMpAtivo] = useState(business.mp_ativo);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function parseReais(value: string): number | null {
    const v = value.trim();
    if (!v) return 0;
    const n = Number(v.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const taxaEntregaCentavos = parseReais(taxaEntrega);
    const pedidoMinimoCentavos = parseReais(pedidoMinimo);
    if (taxaEntregaCentavos === null || pedidoMinimoCentavos === null) {
      setError('Confira os valores em R$ (ex.: 5,00).');
      return;
    }
    const result = merchantSettingsSchema.safeParse({
      pix_chave: pixChave,
      pix_tipo: pixTipo,
      aceita_entrega: aceitaEntrega,
      aceita_retirada: aceitaRetirada,
      taxa_entrega_centavos: taxaEntregaCentavos,
      pedido_minimo_centavos: pedidoMinimoCentavos,
      tempo_preparo_min: tempoPreparo.trim() ? Number(tempoPreparo) : null,
      mp_public_key: mpPublicKey,
      mp_taxa_percentual: mpTaxa.trim() ? Number(mpTaxa.replace(',', '.')) : null,
      mp_ativo: mpAtivo,
    });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Confira os dados.');
      return;
    }
    setSaving(true);
    try {
      await repo().updateBusiness(business.id, {
        pix_chave: result.data.pix_chave || null,
        pix_tipo: result.data.pix_tipo || null,
        aceita_entrega: result.data.aceita_entrega,
        aceita_retirada: result.data.aceita_retirada,
        taxa_entrega_centavos: result.data.taxa_entrega_centavos,
        pedido_minimo_centavos: result.data.pedido_minimo_centavos,
        tempo_preparo_min: result.data.tempo_preparo_min ?? null,
        mp_public_key: result.data.mp_public_key || null,
        mp_taxa_percentual: result.data.mp_taxa_percentual ?? null,
        mp_ativo: result.data.mp_ativo,
      });
      setInfo('Configurações salvas.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  }

  const mpDisponivel = mpCheckoutDisponivel({ ...business, mp_public_key: mpPublicKey || null, mp_taxa_percentual: mpTaxa.trim() ? Number(mpTaxa.replace(',', '.')) : null, mp_ativo: mpAtivo });

  return (
    <form className="form" onSubmit={handleSave} noValidate style={{ marginTop: 12 }}>
      {error ? <p className="form-error">{error}</p> : null}
      {info ? <p className="form-ok">{info}</p> : null}

      <SectionTitle title="Pix" sub="O cliente paga com o código Pix gerado na hora — sem custo para você." />
      <label htmlFor="s-pix">Chave Pix</label>
      <input id="s-pix" value={pixChave} onChange={(e) => setPixChave(e.target.value)} placeholder="CPF, CNPJ, telefone, e-mail ou aleatória" autoComplete="off" maxLength={120} />
      <label htmlFor="s-pix-tipo">Tipo da chave Pix</label>
      <select id="s-pix-tipo" value={pixTipo} onChange={(e) => setPixTipo(e.target.value)}>
        <option value="">Sem chave Pix</option>
        <option value="cpf">CPF</option>
        <option value="cnpj">CNPJ</option>
        <option value="telefone">Telefone</option>
        <option value="email">E-mail</option>
        <option value="aleatoria">Chave aleatória</option>
      </select>

      <SectionTitle title="Entrega e retirada" sub="Como o cliente recebe o pedido." />
      <div className="check-row">
        <label htmlFor="s-entrega">
          <input id="s-entrega" type="checkbox" checked={aceitaEntrega} onChange={(e) => setAceitaEntrega(e.target.checked)} />
          Entrego na casa do cliente
        </label>
        <label htmlFor="s-retirada">
          <input id="s-retirada" type="checkbox" checked={aceitaRetirada} onChange={(e) => setAceitaRetirada(e.target.checked)} />
          O cliente retira no local
        </label>
      </div>
      <label htmlFor="s-taxa-entrega">Taxa de entrega (R$)</label>
      <input id="s-taxa-entrega" value={taxaEntrega} onChange={(e) => setTaxaEntrega(e.target.value)} placeholder="Ex.: 5,00 (em branco = grátis)" inputMode="decimal" maxLength={10} />
      <label htmlFor="s-pedido-min">Pedido mínimo (R$)</label>
      <input id="s-pedido-min" value={pedidoMinimo} onChange={(e) => setPedidoMinimo(e.target.value)} placeholder="Ex.: 20,00 (em branco = sem mínimo)" inputMode="decimal" maxLength={10} />
      <label htmlFor="s-tempo">Tempo médio de preparo (minutos)</label>
      <input id="s-tempo" value={tempoPreparo} onChange={(e) => setTempoPreparo(e.target.value)} placeholder="Ex.: 30" inputMode="numeric" maxLength={4} />

      <SectionTitle title="Cartão online (Mercado Pago)" sub="Para receber por cartão no app. O pagamento acontece na página do Mercado Pago — o app nunca vê o cartão do cliente." />
      <label htmlFor="s-mp-key">
        Chave pública do Mercado Pago
        <span className="hint">É pública — o segredo fica guardado com o administrador. Pegue em: Mercado Pago → Seu negócio → Configurações → Credenciais.</span>
      </label>
      <input id="s-mp-key" value={mpPublicKey} onChange={(e) => setMpPublicKey(e.target.value)} placeholder="APP_USR-…" autoComplete="off" maxLength={120} />
      <label htmlFor="s-mp-taxa">
        Taxa do Mercado Pago (%)
        <span className="hint">A taxa da SUA conta — veja em “Seu negócio &gt; Custos” no Mercado Pago. A taxa é descontada do que você recebe; o cliente paga o mesmo total.</span>
      </label>
      <input id="s-mp-taxa" value={mpTaxa} onChange={(e) => setMpTaxa(e.target.value)} placeholder="Ex.: 4,98" inputMode="decimal" maxLength={6} />
      <div className="check-row">
        <label htmlFor="s-mp-ativo">
          <input id="s-mp-ativo" type="checkbox" checked={mpAtivo} onChange={(e) => setMpAtivo(e.target.checked)} />
          Aceitar cartão online (Mercado Pago)
        </label>
      </div>
      <p className="meta" style={{ marginTop: 8 }}>
        {business.mp_access_token_configurado
          ? 'Access token do Mercado Pago: configurado pelo administrador. '
          : 'Access token do Mercado Pago: ainda NÃO configurado — peça ao administrador para cadastrar o segredo no Vault do Supabase. '}
        {business.mp_webhook_secret_configurado
          ? 'Segredo do webhook: configurado — os pagamentos por cartão são confirmados automaticamente. '
          : 'Segredo do webhook: ainda NÃO configurado — os pagamentos por cartão NÃO serão confirmados automaticamente até o admin cadastrar o segredo no Vault. '}
        {mpDisponivel
          ? 'Cartão online pronto para receber.'
          : 'Cartão online indisponível até chave pública + taxa + access token estarem configurados.'}
      </p>

      <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={saving}>
        {saving ? 'Salvando…' : 'Salvar pagamentos e entrega'}
      </button>
    </form>
  );
}


function OfferEditor({
  business,
  offers,
  onChanged,
}: {
  business: Business;
  offers: Offer[];
  onChanged: () => void;
}) {
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [validaAte, setValidaAte] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const result = offerSchema.safeParse({ titulo, descricao, valida_ate: validaAte });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }
    setSaving(true);
    try {
      await repo().addOffer(business.id, result.data);
      setTitulo('');
      setDescricao('');
      setValidaAte('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível publicar a oferta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <form className="form" onSubmit={handleAdd} noValidate style={{ marginTop: 12 }}>
        {error ? <p className="form-error">{error}</p> : null}
        <label htmlFor="o-titulo">Título da oferta *</label>
        <input id="o-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Pão francês em dobro na sexta" maxLength={80} />
        <label htmlFor="o-desc">Descrição (opcional)</label>
        <input id="o-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Na compra de 1 kg, o 2º sai pela metade" maxLength={200} />
        <label htmlFor="o-ate">Válida até *</label>
        <input id="o-ate" type="date" value={validaAte} onChange={(e) => setValidaAte(e.target.value)} />
        <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }} disabled={saving}>
          {saving ? 'Publicando…' : 'Publicar oferta'}
        </button>
      </form>
      <div style={{ marginTop: 12 }}>
        {offers.length === 0 ? (
          <EmptyState title="Nenhuma oferta ativa." text="Ofertas aparecem na página inicial e na página do seu comércio." />
        ) : (
          offers.map((o) => (
            <div key={o.id} className="card offer-card">
              <strong>{o.titulo}</strong>
              {o.descricao ? <p className="meta" style={{ margin: '4px 0 0' }}>{o.descricao}</p> : null}
              <p className="validade">
                Válida até {new Date(`${o.valida_ate}T12:00:00`).toLocaleDateString('pt-BR')}
              </p>
            </div>
          ))
        )}
      </div>
    </>
  );
}

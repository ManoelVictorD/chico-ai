// Painel do comerciante — gerenciar o próprio negócio: produtos do
// catálogo, ofertas, pedidos recebidos (mudar status) e dados do negócio.
// No modo local, o painel mostra os negócios cadastrados neste aparelho
// (vínculo salvo no cadastro). No modo Supabase, mostra os negócios cujo
// owner_id é o usuário logado (é preciso entrar com a conta).

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import { formatCents, parseReaisToCents } from '../lib/money';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  type Business,
  type Offer,
  type Order,
  type OrderStatus,
  type Product,
} from '../lib/types';
import { offerSchema } from '../api/validation';
import { EmptyState, SectionTitle } from '../components/ui';

export function MerchantPanelView({
  businesses,
  onOpenBusiness,
  onGoToRegister,
  onGoToAccount,
  needsLogin,
}: {
  businesses: Business[];
  onOpenBusiness: (id: string) => void;
  onGoToRegister: () => void;
  onGoToAccount: () => void;
  needsLogin: boolean;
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
            title="Nenhum negócio vinculado a este aparelho."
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
        <MerchantBusinessPanel key={selected.id} business={selected} onOpenBusiness={onOpenBusiness} />
      ) : null}
    </>
  );
}

function MerchantBusinessPanel({
  business,
  onOpenBusiness,
}: {
  business: Business;
  onOpenBusiness: (id: string) => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'produtos' | 'pedidos' | 'ofertas'>('produtos');

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [ps, os, ofs] = await Promise.all([
        repo().listProductsOfBusiness(business.id, false),
        repo().listOrdersOfBusiness(business.id),
        repo().listOffersOfBusiness(business.id),
      ]);
      setProducts(ps);
      setOrders(os);
      setOffers(ofs);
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
        </p>
        <button type="button" className="btn btn-outline btn-block" style={{ marginTop: 10 }} onClick={() => onOpenBusiness(business.id)}>
          Ver como o cliente vê
        </button>
      </div>

      <div className="chip-row" style={{ marginTop: 12 }} role="tablist" aria-label="Seções do painel">
        {(['produtos', 'pedidos', 'ofertas'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className="chip"
            role="tab"
            aria-selected={tab === t}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t === 'produtos' ? `Produtos (${products.length})` : t === 'pedidos' ? `Pedidos (${orders.length})` : `Ofertas (${offers.length})`}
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
        <OrderList orders={orders} onStatus={handleStatus} />
      ) : (
        <OfferEditor business={business} offers={offers} onChanged={refresh} />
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

function OrderList({
  orders,
  onStatus,
}: {
  orders: Order[];
  onStatus: (orderId: string, status: OrderStatus) => void;
}) {
  const nextStatus: Record<OrderStatus, OrderStatus | null> = {
    enviado: 'confirmado',
    confirmado: 'preparando',
    preparando: 'a_caminho',
    a_caminho: 'entregue',
    entregue: null,
    cancelado: null,
  };
  if (orders.length === 0) {
    return (
      <div style={{ marginTop: 12 }}>
        <EmptyState title="Nenhum pedido ainda." text="Os pedidos dos clientes aparecem aqui — e você muda o status a cada etapa." />
      </div>
    );
  }
  return (
    <div style={{ marginTop: 12 }}>
      {orders.map((o) => (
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
        </article>
      ))}
    </div>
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

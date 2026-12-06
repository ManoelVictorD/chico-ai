// Meus pedidos — o morador acompanha o que pediu (neste aparelho, no modo
// local; na conta, no modo Supabase). Status atualizado pelo comércio.

import { formatCents } from '../lib/money';
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, type Order } from '../lib/types';
import { EmptyState, SectionTitle } from '../components/ui';

export function OrdersView({ orders }: { orders: Order[] }) {
  return (
    <>
      <SectionTitle title="Meus pedidos" sub="Acompanhe o andamento dos seus pedidos" />
      {orders.length === 0 ? (
        <div style={{ marginTop: 12 }}>
          <EmptyState
            title="Nenhum pedido ainda."
            text="Seus pedidos aparecem aqui depois que você confirma um pedido no carrinho."
          />
        </div>
      ) : (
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
                {new Date(o.criado_em).toLocaleString('pt-BR', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                · {PAYMENT_METHOD_LABELS[o.pagamento]}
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
              </p>
              {o.entrega ? <p className="meta" style={{ margin: '4px 0 0' }}>{o.entrega}</p> : null}
            </article>
          ))}
        </div>
      )}
    </>
  );
}

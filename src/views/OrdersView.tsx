// Meus pedidos — o morador acompanha o que pediu (na conta dele).
// Status atualizado pelo comércio.
//
// O detalhe do pedido reúne tudo o que o cliente precisa: linha do tempo
// (histórico de status + confirmações), mapa com a moto durante a entrega
// ativa, chat com o comércio (tempo real), WhatsApp + ligação, código de
// retirada de 4 dígitos, confirmação de recebimento e reclamações
// (abrir, acompanhar, reabrir uma vez, aceitar/recusar a devolução).

import { useEffect, useState } from 'react';
import type { AuthUser } from '../api/auth';
import { formatCents } from '../lib/money';
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, type Business, type Order } from '../lib/types';
import { EmptyState, orderBadge, SectionTitle } from '../components/ui';
import { IconCart } from '../components/icons';
import { OrderDetail } from './orders/OrderDetail';
import { formatarData } from './orders/shared';
export { ComplaintEvents } from './orders/shared';

export function OrdersView({
  orders,
  user,
  businesses,
}: {
  orders: Order[];
  user: AuthUser | null;
  businesses: Business[];
}) {
  const [localOrders, setLocalOrders] = useState(orders);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setLocalOrders(orders);
  }, [orders]);

  const selected = selectedId ? (localOrders.find((o) => o.id === selectedId) ?? null) : null;

  if (selected) {
    const business = businesses.find((b) => b.id === selected.business_id) ?? null;
    return (
      <OrderDetail
        order={selected}
        user={user}
        business={business}
        onBack={() => setSelectedId(null)}
        onOrderUpdated={(fresh) => setLocalOrders((prev) => prev.map((o) => (o.id === fresh.id ? fresh : o)))}
      />
    );
  }

  return (
    <>
      <SectionTitle title="Meus pedidos" sub="Acompanhe o andamento dos seus pedidos" />
      {localOrders.length === 0 ? (
        <div style={{ marginTop: 12 }}>
          <EmptyState
            icon={<IconCart className="icon" />}
            title="Nenhum pedido ainda."
            text="Seus pedidos aparecem aqui depois que você confirma um pedido no carrinho."
          />
        </div>
      ) : (
        <div style={{ marginTop: 12 }}>
          {localOrders.map((o) => (
            <article key={o.id} className="card" aria-label={`Pedido ${o.id}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong>{o.id}</strong>
                <span className={`badge ${orderBadge(o.status)}`}>
                  {ORDER_STATUS_LABELS[o.status]}
                </span>
              </div>
              <p className="meta" style={{ margin: '6px 0 0' }}>
                {formatarData(o.criado_em)} · {PAYMENT_METHOD_LABELS[o.pagamento]}
              </p>
              <ul style={{ margin: '10px 0 0', paddingLeft: 18 }}>
                {o.itens.map((it) => (
                  <li key={it.product_id}>
                    {it.quantidade}× {it.nome} — {formatCents(it.preco_centavos * it.quantidade)}
                  </li>
                ))}
              </ul>
              <p className="order-total" style={{ margin: '10px 0 0' }}>
                Total: <strong>{formatCents(o.total_centavos)}</strong>
              </p>
              {o.entrega ? <p className="meta" style={{ margin: '4px 0 0' }}>{o.entrega}</p> : null}
              <button type="button" className="btn btn-outline btn-block" style={{ marginTop: 12 }} onClick={() => setSelectedId(o.id)}>
                Ver detalhes, chat e rastreamento
              </button>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

// Pedidos e entregas do painel do comerciante.
// Extraído de MerchantPanelView.tsx (monolito >800 linhas, A89/A107)
// sem mudar comportamento — mesmos componentes, mesmas props.

import { useState } from 'react';
import { repo } from '../../api/directory';
import { formatCents } from '../../lib/money';
import { COURIER_STATUS_LABELS, COURIER_VEHICLE_LABELS, DELIVERY_STATUS_LABELS, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, type Business, type Courier, type Delivery, type Order, type OrderStatus } from '../../lib/types';
import { courierBadge, deliveryBadge, EmptyState, orderBadge } from '../../components/ui';
import { IconCart, IconMoto } from '../../components/icons';

export function CourierManager({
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
          icon={<IconMoto className="icon" />}
          title="Nenhum entregador vinculado ainda."
          text="Quando um motoboy se cadastrar e for vinculado ao seu comércio, ele aparece aqui — e você pode escolhê-lo na hora de enviar cada pedido."
        />
      ) : (
        couriers.map((c) => (
          <div key={c.id} className="card product-row">
            <div className="product-info">
              <strong>{c.nome}</strong>
              <span className="meta">
                {c.veiculo ? COURIER_VEHICLE_LABELS[c.veiculo] : 'Veículo não informado'}
                {c.placa ? ` · ${c.placa}` : ''}
              </span>
              <span className={`badge ${courierBadge(c.status)}`}>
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

export function OrderList({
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
        <EmptyState icon={<IconCart className="icon" />} title="Nenhum pedido ainda." text="Os pedidos dos clientes aparecem aqui — e você muda o status a cada etapa." />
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
              <span className={`badge ${orderBadge(o.status)}`}>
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

export function DeliveryChoice({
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
      <div style={{ marginTop: 12, borderTop: '1px solid var(--color-outline-variant)', paddingTop: 10 }}>
        <p style={{ margin: 0 }}>
          Entrega: <strong>{delivery.tipo === 'pool' ? 'Motoboy do pool' : 'Entregador próprio'}</strong>
          {' · '}
          <span className={`badge ${deliveryBadge(delivery.status)}`}>
            {DELIVERY_STATUS_LABELS[delivery.status]}
          </span>
        </p>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          {courier ? `Entregador: ${courier.nome}${courier.telefone ? ` (${courier.telefone})` : ''}` : 'Nenhum motoboy aceitou ainda — os motoboys do pool foram avisados.'}
        </p>
        {delivery.codigo_retirada && delivery.status !== 'cancelado' ? (
          <p style={{ margin: '8px 0 0' }}>
            Código de retirada: <strong style={{ letterSpacing: '0.2em' }}>{delivery.codigo_retirada}</strong>
            {' — '}
            <span className="meta">o cliente e o motoboy veem o mesmo código; a retirada e a entrega só avançam com ele.</span>
          </p>
        ) : null}
        {delivery.status === 'aguardando_entregador' ? (
          <button type="button" className="btn btn-text" style={{ marginTop: 8 }} disabled={saving} onClick={() => void handleCancel()}>
            Cancelar solicitação do pool
          </button>
        ) : null}
      </div>
    );
  }

  if (!canChoose) return null;

  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--color-outline-variant)', paddingTop: 10 }}>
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

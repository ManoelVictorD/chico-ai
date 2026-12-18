// Detalhe do pedido (linha do tempo, mapa, chat, reclamação).
// Extraído de OrdersView.tsx (monolito >800 linhas, A89/A107)
// sem mudar comportamento.

import { useEffect, useRef, useState } from 'react';
import type { AuthUser } from '../../api/auth';
import { repo } from '../../api/directory';
import { getSupabase } from '../../lib/supabase';
import { formatCents } from '../../lib/money';
import { telLink, waLinkPedido } from '../../lib/contacts';
import { DELIVERY_STATUS_LABELS, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, type Business, type Complaint, type Coupon, type Delivery, type Order, type OrderMessage, type OrderStatus, type OrderStatusHistory } from '../../lib/types';
import { orderBadge, SectionTitle } from '../../components/ui';
import { OrderMap } from '../../components/OrderMap';
import { ComplaintSection } from './ComplaintSection';
import { OrderTimeline, formatarData } from './shared';

export function OrderDetail({
  order,
  user,
  business,
  onBack,
  onOrderUpdated,
}: {
  order: Order;
  user: AuthUser | null;
  business: Business | null;
  onBack: () => void;
  onOrderUpdated: (order: Order) => void;
}) {
  const [atual, setAtual] = useState(order);
  const [history, setHistory] = useState<OrderStatusHistory[]>([]);
  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [chatText, setChatText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const entregaAtiva = delivery !== null && ['aceita', 'retirado', 'a_caminho'].includes(delivery.status);
  const wa = business ? waLinkPedido(business.whatsapp, business.nome, atual.id) : null;
  const tel = business ? telLink(business.telefone) : null;

  async function carregarHistorico() {
    try {
      setHistory(await repo().listOrderStatusHistory(atual.id));
    } catch {
      // Histórico é apoio — o pedido continua visível sem ele.
    }
  }

  async function carregarTudo() {
    setLoading(true);
    setError(null);
    try {
      const [h, msgs, del, comps, cps, partner] = await Promise.all([
        repo().listOrderStatusHistory(atual.id),
        repo().listOrderMessages(atual.id),
        repo().getDeliveryOfOrder(atual.id),
        repo().listMyComplaints(),
        repo().listMyCoupons(),
        repo().getChatPartnerId(atual.id),
      ]);
      setHistory(h);
      setMessages(msgs);
      setDelivery(del);
      setComplaints(comps.filter((c) => c.order_id === atual.id));
      setCoupons(cps);
      setPartnerId(partner);
      await repo().markMessagesAsRead(atual.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o detalhe do pedido.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void carregarTudo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual.id]);

  // Tempo real: mensagem nova no chat + mudança de status do pedido.
  useEffect(() => {
    const client = getSupabase();
    if (!client) return;
    const canal = client
      .channel(`pedido:${atual.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'order_messages', filter: `order_id=eq.${atual.id}` },
        (payload) => {
          const msg = payload.new as OrderMessage;
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (user && msg.receiver_id === user.id) void repo().markMessagesAsRead(atual.id);
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${atual.id}` },
        () => {
          void repo()
            .getOrder(atual.id)
            .then((fresh) => {
              if (fresh) {
                setAtual(fresh);
                onOrderUpdated(fresh);
              }
            })
            .catch(() => undefined);
          void carregarHistorico();
          void repo()
            .getDeliveryOfOrder(atual.id)
            .then(setDelivery)
            .catch(() => undefined);
        },
      )
      .subscribe();
    return () => {
      void client.removeChannel(canal);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual.id, user?.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!partnerId) {
      setError('Não foi possível identificar o comércio para o chat — fale pelo WhatsApp abaixo.');
      return;
    }
    const texto = chatText.trim();
    if (!texto) return;
    setSendingChat(true);
    setError(null);
    try {
      const msg = await repo().sendOrderMessage(atual.id, partnerId, texto);
      setMessages((prev) => [...prev, msg]);
      setChatText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setSendingChat(false);
    }
  }

  async function handleConfirmReceipt() {
    setConfirmingReceipt(true);
    setError(null);
    setInfo(null);
    try {
      await repo().confirmReceipt(atual.id);
      const fresh = await repo().getOrder(atual.id);
      if (fresh) {
        setAtual(fresh);
        onOrderUpdated(fresh);
      }
      setInfo('Recebimento confirmado — obrigado!');
      await carregarHistorico();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível confirmar o recebimento.');
    } finally {
      setConfirmingReceipt(false);
    }
  }

  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        ← Voltar aos meus pedidos
      </button>
      <SectionTitle title={`Pedido ${atual.id}`} sub={business ? business.nome : 'Acompanhamento do pedido'} />
      <div style={{ marginTop: 12 }}>
        <span className={`badge ${orderBadge(atual.status)}`}>
          {ORDER_STATUS_LABELS[atual.status]}
        </span>
      </div>

      {error ? <p className="form-error" style={{ marginTop: 12 }}>{error}</p> : null}
      {info ? <p className="form-ok" style={{ marginTop: 12 }}>{info}</p> : null}

      {atual.status === 'enviado' ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>
            O comércio tem <strong>15 minutos</strong> para confirmar seu pedido. Se não
            confirmar nesse tempo, o pedido é cancelado automaticamente e você é avisado.
          </p>
        </div>
      ) : null}

      {/* Código de retirada (4 dígitos, gerado no banco quando a entrega é criada). */}
      {delivery && delivery.status !== 'cancelado' ? (
        <div className="pickup-code" style={{ marginTop: 12 }}>
          <h3>Código de retirada</h3>
          <p className="code">{delivery.codigo_retirada ?? '—'}</p>
          <p>
            Mostre este código ao motoboy na hora de receber — ele só confirma a
            entrega com ele. Entrega: {DELIVERY_STATUS_LABELS[delivery.status]}.
          </p>
        </div>
      ) : atual.entrega === 'Retirada no local' ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p className="meta" style={{ margin: 0 }}>
            Retirada no local — informe o número do pedido no balcão do comércio.
          </p>
        </div>
      ) : null}

      {/* Mapa com a moto — só durante a entrega ativa (LGPD). */}
      {entregaAtiva && delivery ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 className="subsection-title" style={{ marginBottom: 8 }}>Onde está seu pedido</h3>
          <OrderMap
            deliveryId={delivery.id}
            businessLat={business?.latitude ?? null}
            businessLng={business?.longitude ?? null}
            businessName={business?.nome ?? 'Comércio'}
          />
        </div>
      ) : null}

      {/* Itens + total. */}
      <div className="card" style={{ marginTop: 12 }}>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {atual.itens.map((it) => (
            <li key={it.product_id}>
              {it.quantidade}× {it.nome} — {formatCents(it.preco_centavos * it.quantidade)}
            </li>
          ))}
        </ul>
        <p style={{ margin: '10px 0 0' }}>
          Total: <strong>{formatCents(atual.total_centavos)}</strong>
          {atual.desconto_centavos ? ` · desconto do cupom: −${formatCents(atual.desconto_centavos)}` : ''}
          {atual.cupom_codigo ? ` · cupom ${atual.cupom_codigo}` : ''}
        </p>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          {formatarData(atual.criado_em)} · {PAYMENT_METHOD_LABELS[atual.pagamento]}
          {atual.entrega ? ` · ${atual.entrega}` : ''}
        </p>
        {atual.observacao ? <p className="meta" style={{ margin: '4px 0 0' }}>Obs.: {atual.observacao}</p> : null}
      </div>

      {/* Linha do tempo (§8.10): 5 nós + histórico detalhado. */}
      <div className="card" style={{ marginTop: 12 }}>
        <h3 className="subsection-title" style={{ marginBottom: 12 }}>Andamento</h3>
        {loading ? (
          <p className="meta" style={{ margin: 0 }}>Carregando andamento…</p>
        ) : (
          <>
            <OrderTimeline status={atual.status} history={history} />
            {history.length === 0 ? (
              <p className="meta" style={{ margin: '12px 0 0' }}>Pedido enviado — aguardando a confirmação do comércio.</p>
            ) : (
              <ol className="history-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <strong>{ORDER_STATUS_LABELS[h.status_novo as OrderStatus] ?? h.status_novo}</strong>
                    {h.detalhe ? <span> — {h.detalhe}</span> : null}
                    {' · '}
                    {formatarData(h.criado_em)}
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>

      {/* Confirmar recebimento. */}
      {atual.status === 'entregue' && !atual.recebimento_confirmado_em ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 className="subsection-title" style={{ marginBottom: 8 }}>Recebeu o pedido?</h3>
          <p className="meta" style={{ margin: '0 0 10px' }}>
            Confirme o recebimento para fechar o pedido — fica registrado no histórico.
          </p>
          <button type="button" className="btn btn-secondary btn-block" disabled={confirmingReceipt} onClick={() => void handleConfirmReceipt()}>
            {confirmingReceipt ? 'Confirmando…' : 'Confirmar recebimento'}
          </button>
        </div>
      ) : atual.recebimento_confirmado_em ? (
        <p className="meta" style={{ marginTop: 12 }}>
          Recebimento confirmado em {formatarData(atual.recebimento_confirmado_em)}.
        </p>
      ) : null}

      {/* Falar com o comércio: WhatsApp do pedido + ligação. */}
      <div className="card" style={{ marginTop: 12 }}>
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>Falar com o comércio</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {wa ? (
            <a className="btn btn-outline" style={{ flex: 1 }} href={wa} target="_blank" rel="noopener noreferrer">
              WhatsApp sobre este pedido
            </a>
          ) : null}
          {tel ? (
            <a className="btn btn-outline" style={{ flex: 1 }} href={tel}>
              Ligar
            </a>
          ) : null}
          {!wa && !tel ? (
            <p className="meta" style={{ margin: 0 }}>Este comércio não informou WhatsApp nem telefone.</p>
          ) : null}
        </div>
      </div>

      {/* Chat do pedido. */}
      <div className="card" style={{ marginTop: 12 }}>
        <h3 className="subsection-title" style={{ marginBottom: 4 }}>Conversa sobre o pedido</h3>
        <p className="meta" style={{ margin: '0 0 12px' }}>
          Só você e o comércio veem esta conversa. As mensagens chegam em tempo real.
        </p>
        {messages.length === 0 ? (
          <p className="meta" style={{ margin: '0 0 12px' }}>Nenhuma mensagem ainda — escreva a primeira abaixo.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
            {messages.map((m) => {
              const minha = user !== null && m.sender_id === user.id;
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: minha ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: minha ? 'var(--color-primary)' : 'var(--color-info-container)',
                    color: minha ? '#fff' : 'var(--color-on-surface)',
                    borderRadius: 12,
                    padding: '8px 12px',
                  }}
                >
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.conteudo}</p>
                  <span className="meta" style={{ color: minha ? 'rgba(255,255,255,.8)' : undefined, fontSize: '0.75rem' }}>
                    {formatarData(m.criado_em)}
                  </span>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>
        )}
        {partnerId ? (
          <form onSubmit={handleSendChat} style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Escreva sua mensagem…"
              maxLength={2000}
              aria-label="Mensagem para o comércio"
              style={{ flex: 1 }}
            />
            <button type="submit" className="btn btn-primary" disabled={sendingChat || !chatText.trim()}>
              {sendingChat ? 'Enviando…' : 'Enviar'}
            </button>
          </form>
        ) : (
          <p className="meta" style={{ margin: 0 }}>
            O chat abre quando o comércio confirma o pedido — enquanto isso, use o WhatsApp acima.
          </p>
        )}
      </div>

      {/* Reclamações. */}
      <ComplaintSection
        order={atual}
        complaints={complaints}
        coupons={coupons}
        onChanged={() => void carregarTudo()}
      />
    </>
  );
}

/** Reclamações do pedido (cliente): abrir, acompanhar, ver a resposta e o
 *  cupom gerado, reabrir uma vez e aceitar/recusar a devolução proposta. */

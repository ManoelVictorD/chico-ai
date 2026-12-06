// Meus pedidos — o morador acompanha o que pediu (na conta dele).
// Status atualizado pelo comércio.
//
// O detalhe do pedido reúne tudo o que o cliente precisa: linha do tempo
// (histórico de status + confirmações), mapa com a moto durante a entrega
// ativa, chat com o comércio (tempo real), WhatsApp + ligação, código de
// retirada de 4 dígitos, confirmação de recebimento e reclamações
// (abrir, acompanhar, reabrir uma vez, aceitar/recusar a devolução).

import { useEffect, useRef, useState } from 'react';
import type { AuthUser } from '../api/auth';
import { repo } from '../api/directory';
import { getSupabase } from '../lib/supabase';
import { formatCents } from '../lib/money';
import { telLink, waLinkPedido } from '../lib/contacts';
import {
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_RESOLUTION_LABELS,
  COMPLAINT_STATUS_LABELS,
  DELIVERY_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  type Business,
  type Complaint,
  type ComplaintCategory,
  type ComplaintEvent,
  type Coupon,
  type Delivery,
  type Order,
  type OrderMessage,
  type OrderStatus,
  type OrderStatusHistory,
} from '../lib/types';
import { complaintBadge, EmptyState, orderBadge, SectionTitle } from '../components/ui';
import { IconCart, IconCheck } from '../components/icons';
import { OrderMap } from '../components/OrderMap';

const COMPLAINT_ABERTA: Complaint['status'][] = ['aberta', 'em_analise', 'aguardando_consentimento', 'reaberta'];

function formatarData(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function valorCupom(c: Coupon): string {
  if (c.tipo === 'percentual' && c.valor_percentual !== null) return `${c.valor_percentual}% de desconto`;
  if (c.tipo === 'fixo' && c.valor_centavos !== null) return formatCents(c.valor_centavos);
  return 'Desconto';
}

/* Linha do tempo do pedido (§8.10): 5 nós (Pedido feito → Confirmado →
 * Em preparo → Saiu para entrega → Entregue). Concluído = círculo verde
 * com check; atual = círculo azul com ponto pulsante céu; futuro =
 * cinza. O progresso vem do status atual + do histórico (o maior passo
 * alcançado); cancelado deixa todos os nós futuros + aviso. */
const TIMELINE_STEPS: { status: OrderStatus; rotulo: string }[] = [
  { status: 'enviado', rotulo: 'Pedido feito' },
  { status: 'confirmado', rotulo: 'Confirmado' },
  { status: 'preparando', rotulo: 'Em preparo' },
  { status: 'a_caminho', rotulo: 'Saiu para entrega' },
  { status: 'entregue', rotulo: 'Entregue' },
];

function indicePasso(s: string): number {
  return TIMELINE_STEPS.findIndex((p) => p.status === s);
}

function OrderTimeline({ status, history }: { status: OrderStatus; history: OrderStatusHistory[] }) {
  let atual = indicePasso(status);
  for (const h of history) atual = Math.max(atual, indicePasso(h.status_novo));
  const cancelado = status === 'cancelado';
  const todosConcluidos = status === 'entregue';
  const tempoDe = (s: OrderStatus) => {
    const h = history.find((x) => x.status_novo === s);
    return h ? formatarData(h.criado_em) : null;
  };
  return (
    <>
      <ol className="timeline">
        {TIMELINE_STEPS.map((p, i) => {
          const cls = cancelado
            ? 'todo'
            : i < atual || (todosConcluidos && i === atual)
              ? 'done'
              : i === atual
                ? 'current'
                : 'todo';
          const tempo = tempoDe(p.status);
          return (
            <li key={p.status} className={cls}>
              <span className="timeline-dot" aria-hidden="true">
                {cls === 'done' ? (
                  <IconCheck className="icon" />
                ) : cls === 'current' ? (
                  <span className="pulse-dot" />
                ) : null}
              </span>
              <span className="timeline-label">{p.rotulo}</span>
              {tempo ? (
                <>
                  <br />
                  <span className="timeline-time">{tempo}</span>
                </>
              ) : null}
            </li>
          );
        })}
      </ol>
      {cancelado ? (
        <p className="timeline-note">Pedido cancelado — veja o histórico abaixo.</p>
      ) : null}
    </>
  );
}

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

function OrderDetail({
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
function ComplaintSection({
  order,
  complaints,
  coupons,
  onChanged,
}: {
  order: Order;
  complaints: Complaint[];
  coupons: Coupon[];
  onChanged: () => void;
}) {
  const [categoria, setCategoria] = useState<ComplaintCategory>('item_errado');
  const [itemId, setItemId] = useState('');
  const [descricao, setDescricao] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reopenFor, setReopenFor] = useState<string | null>(null);
  const [reopenComment, setReopenComment] = useState('');

  const temAberta = complaints.some((c) => COMPLAINT_ABERTA.includes(c.status));

  async function handleOpen(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (descricao.trim().length < 10) {
      setError('Descreva o problema com no mínimo 10 caracteres — o comércio precisa entender o que houve.');
      return;
    }
    setSending(true);
    try {
      let fotoUrl: string | null = null;
      if (foto) fotoUrl = await repo().uploadComplaintPhoto(foto, order.id);
      await repo().openComplaint(order.id, categoria, descricao.trim(), fotoUrl, itemId || null);
      setDescricao('');
      setFoto(null);
      setItemId('');
      setInfo('Reclamação aberta — o comércio tem até 2 horas para responder (depois disso, o app aplica a resposta padrão, a mais favorável a você).');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível abrir a reclamação.');
    } finally {
      setSending(false);
    }
  }

  async function handleReopen(c: Complaint) {
    setBusyId(c.id);
    setError(null);
    try {
      await repo().reopenComplaint(c.id, reopenComment.trim() || undefined);
      setReopenFor(null);
      setReopenComment('');
      setInfo('Reclamação reaberta — o comércio vai responder de novo. É a única reabertura.');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível reabrir a reclamação.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConsent(c: Complaint, aceitar: boolean) {
    setBusyId(c.id);
    setError(null);
    try {
      if (aceitar) await repo().confirmComplaintRefund(c.id);
      else await repo().rejectComplaintRefund(c.id);
      setInfo(
        aceitar
          ? 'Devolução aceita — o comércio vai executar o estorno e te avisar.'
          : 'Devolução recusada — a reclamação volta para o comércio resolver de outra forma.',
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar sua resposta.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 className="subsection-title" style={{ marginBottom: 4 }}>Reclamações</h3>
      <p className="meta" style={{ margin: '0 0 12px' }}>
        Algum problema com o pedido? O comércio responde — e, se não responder
        em 2 horas, o app aplica a resposta padrão (a mais favorável a você).
      </p>
      {error ? <p className="form-error">{error}</p> : null}
      {info ? <p className="form-ok">{info}</p> : null}

      {complaints.length === 0 && !temAberta ? <p className="meta" style={{ margin: '0 0 12px' }}>Nenhuma reclamação neste pedido.</p> : null}

      {complaints.map((c) => {
        const cupom = c.cupom_id ? (coupons.find((cp) => cp.id === c.cupom_id) ?? null) : null;
        return (
          <article key={c.id} className="card" style={{ marginTop: 8 }} aria-label={`Reclamação ${c.id}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <strong>{COMPLAINT_CATEGORY_LABELS[c.categoria]}</strong>
              <span className={`badge ${complaintBadge(c.status)}`}>{COMPLAINT_STATUS_LABELS[c.status]}</span>
            </div>
            <p className="meta" style={{ margin: '6px 0 0' }}>
              Aberta em {formatarData(c.criado_em)} · resposta até {formatarData(c.prazo_resposta_ate)}
            </p>
            <p style={{ margin: '8px 0 0' }}>{c.descricao}</p>
            {c.foto_url ? (
              <p style={{ margin: '8px 0 0' }}>
                <a href={c.foto_url} target="_blank" rel="noopener noreferrer">
                  Ver a foto enviada
                </a>
              </p>
            ) : null}
            {c.resolucao_opcao ? (
              <p style={{ margin: '8px 0 0' }}>
                Resposta do comércio: <strong>{COMPLAINT_RESOLUTION_LABELS[c.resolucao_opcao]}</strong>
                {c.resolucao_mensagem ? ` — ${c.resolucao_mensagem}` : ''}
                {c.resolucao_por ? ` (${c.resolucao_por === 'comerciante' ? 'pelo comércio' : 'resposta padrão'})` : ''}
              </p>
            ) : null}
            {cupom ? (
              <p style={{ margin: '8px 0 0' }}>
                Cupom gerado: <strong>{cupom.codigo}</strong> ({valorCupom(cupom)}) · válido até{' '}
                {new Date(cupom.validade).toLocaleDateString('pt-BR')} · use no próximo pedido.
              </p>
            ) : null}
            {c.devolucao_valor_centavos !== null && c.devolucao_valor_centavos > 0 ? (
              <p style={{ margin: '8px 0 0' }}>
                Devolução proposta: <strong>{formatCents(c.devolucao_valor_centavos)}</strong>
                {c.devolucao_forma ? ` via ${c.devolucao_forma === 'pix' ? 'Pix' : 'estorno no cartão'}` : ''}
                {c.devolucao_status === 'executada' ? ' · devolução executada — o pedido foi para “Reembolsado”.' : ''}
              </p>
            ) : null}

            {c.status === 'aguardando_consentimento' && c.devolucao_valor_centavos ? (
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={busyId === c.id}
                  onClick={() => void handleConsent(c, true)}
                >
                  Aceito a devolução de {formatCents(c.devolucao_valor_centavos)}
                </button>
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} disabled={busyId === c.id} onClick={() => void handleConsent(c, false)}>
                  Não aceito
                </button>
              </div>
            ) : null}

            {c.status === 'resolvida' && c.reaberturas === 0 ? (
              reopenFor === c.id ? (
                <form
                  style={{ marginTop: 12 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleReopen(c);
                  }}
                >
                  <label htmlFor={`reabrir-${c.id}`}>Por que reabrir? (opcional)</label>
                  <input
                    id={`reabrir-${c.id}`}
                    value={reopenComment}
                    onChange={(e) => setReopenComment(e.target.value)}
                    placeholder="Ex.: a resposta não resolveu o problema"
                    maxLength={200}
                  />
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busyId === c.id}>
                      Confirmar reabertura (única)
                    </button>
                    <button type="button" className="btn btn-text" onClick={() => setReopenFor(null)}>
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <button type="button" className="btn btn-outline" style={{ marginTop: 12 }} onClick={() => setReopenFor(c.id)}>
                  Reabrir reclamação (uma única vez)
                </button>
              )
            ) : null}

            <ComplaintEvents complaintId={c.id} />
          </article>
        );
      })}

      {!temAberta ? (
        <form className="form" onSubmit={handleOpen} noValidate style={{ marginTop: 12 }}>
          <SectionTitle title="Abrir reclamação" sub="Conte o que houve — o comércio responde em até 2 horas." />
          <label htmlFor="rec-cat">O que aconteceu? *</label>
          <select id="rec-cat" value={categoria} onChange={(e) => setCategoria(e.target.value as ComplaintCategory)}>
            {(Object.keys(COMPLAINT_CATEGORY_LABELS) as ComplaintCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {COMPLAINT_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
          <label htmlFor="rec-item">Item do pedido (opcional)</label>
          <select id="rec-item" value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">O pedido inteiro</option>
            {order.itens.map((it) => (
              <option key={it.product_id} value={it.product_id}>
                {it.nome}
              </option>
            ))}
          </select>
          <label htmlFor="rec-desc">Descreva o problema *</label>
          <textarea
            id="rec-desc"
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder="Ex.: o lanche veio sem o refrigerante que pedi"
            maxLength={1000}
            rows={3}
          />
          <label htmlFor="rec-foto">Foto (opcional)</label>
          <input
            id="rec-foto"
            type="file"
            accept="image/*"
            onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
          />
          {foto ? <p className="meta" style={{ margin: '4px 0 0' }}>Foto escolhida: {foto.name}</p> : null}
          <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }} disabled={sending}>
            {sending ? 'Enviando…' : 'Abrir reclamação'}
          </button>
        </form>
      ) : (
        <p className="meta" style={{ marginTop: 12 }}>
          Você já tem uma reclamação aberta neste pedido — acompanhe a resposta acima.
        </p>
      )}
    </div>
  );
}

/** Histórico de eventos de uma reclamação (abertura, resposta, reabertura…).
 *  Exportado para o painel do comerciante (mesma leitura, do outro lado). */
export function ComplaintEvents({ complaintId }: { complaintId: string }) {
  const [events, setEvents] = useState<ComplaintEvent[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vivo = true;
    repo()
      .listComplaintEvents(complaintId)
      .then((list) => {
        if (vivo) setEvents(list);
      })
      .catch(() => {
        if (vivo) setError(true);
      });
    return () => {
      vivo = false;
    };
  }, [complaintId]);

  if (error || events.length === 0) return null;
  return (
    <ol style={{ margin: '10px 0 0', paddingLeft: 18 }}>
      {events.map((ev) => (
        <li key={ev.id} className="meta" style={{ marginBottom: 4 }}>
          {ev.evento}
          {ev.detalhe ? ` — ${ev.detalhe}` : ''}
          {' · '}
          {formatarData(ev.criado_em)}
        </li>
      ))}
    </ol>
  );
}

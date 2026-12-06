// Painel do motoboy — o entregador logado vê as entregas do pool
// disponíveis (aceita), as entregas dele (atualiza o status) e envia a
// posição ao vivo durante a entrega ativa (GPS — o cliente acompanha no
// mapa; a posição é apagada ao fim da entrega, LGPD).
// RLS: o motoboy só vê as entregas dele + as do pool aguardando aceite.

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import type { AuthUser } from '../api/auth';
import { formatCents } from '../lib/money';
import {
  COURIER_STATUS_LABELS,
  COURIER_VEHICLE_LABELS,
  DELIVERY_STATUS_LABELS,
  type Business,
  type Courier,
  type Delivery,
  type DeliveryStatus,
  type Order,
} from '../lib/types';
import { IconMoto } from '../components/icons';
import { AvailabilitySwitch, courierBadge, deliveryBadge, EmptyState, SectionTitle } from '../components/ui';

const NEXT_DELIVERY_STATUS: Record<DeliveryStatus, DeliveryStatus | null> = {
  aguardando_entregador: null,
  // 'aceita' → 'retirado' e 'a_caminho' → 'entregue' NÃO avançam pelo botão
  // genérico: exigem o código de 4 dígitos (confirmPickup/confirmDelivery).
  aceita: null,
  retirado: 'a_caminho',
  a_caminho: null,
  entregue: null,
  cancelado: null,
};

export function CourierPanelView({
  user,
  onGoToAccount,
  onGoToCourierSignup,
}: {
  user: AuthUser | null;
  onGoToAccount: () => void;
  onGoToCourierSignup: () => void;
}) {
  const [courier, setCourier] = useState<Courier | null>(null);
  const [pool, setPool] = useState<Delivery[]>([]);
  const [mine, setMine] = useState<Delivery[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [orders, setOrders] = useState<Record<string, Order>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Código de 4 dígitos digitado por entrega (retirada / entrega).
  const [codigos, setCodigos] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'disponiveis' | 'a_caminho' | 'concluidas'>('disponiveis');

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const c = await repo().listMyCourier();
      setCourier(c);
      if (c && c.status === 'aprovado') {
        const [p, m, bs] = await Promise.all([
          repo().listPoolDeliveriesAvailable(),
          repo().listMyDeliveries(),
          repo().listActiveBusinesses(),
        ]);
        setPool(p);
        setMine(m);
        setBusinesses(bs);
        // Pedidos das entregas (o motoboy lê o pedido da entrega dele —
        // policy "orders_select_courier", 009: endereço + total + itens).
        // O RLS devolve só os pedidos que ele pode ver; o resto fica vazio
        // sem quebrar o painel.
        try {
          const list = await repo().listMyOrders();
          const map: Record<string, Order> = {};
          for (const o of list) map[o.id] = o;
          setOrders(map);
        } catch {
          setOrders({});
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o painel.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (user) void refresh();
    else setLoading(false);
  }, [user]);

  if (!user) {
    return (
      <>
        <SectionTitle title="Painel do motoboy" sub="Suas entregas e o pool da cidade" />
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>Entre com a sua conta de entregador para ver suas entregas.</p>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToAccount}>
            Entrar com minha conta
          </button>
        </div>
      </>
    );
  }

  if (loading) {
    return (
      <>
        <SectionTitle title="Painel do motoboy" sub="Suas entregas e o pool da cidade" />
        <div className="card" style={{ marginTop: 12 }}>
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      </>
    );
  }

  if (!courier) {
    return (
      <>
        <SectionTitle title="Painel do motoboy" sub="Suas entregas e o pool da cidade" />
        <div style={{ marginTop: 12 }}>
          <EmptyState
            title="Você ainda não se cadastrou como entregador."
            text="O cadastro leva 2 minutos e precisa da aprovação do admin — depois disso, as entregas do pool aparecem aqui."
          />
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToCourierSignup}>
            Quero entregar (cadastrar)
          </button>
        </div>
      </>
    );
  }

  // A partir daqui o courier existe (o return acima cobre o null) — mas
  // o TS não estreita state dentro de closures: captura em const locais.
  const courierId = courier.id;
  const courierDisponivel = courier.disponivel;

  const businessName = (id: string) => businesses.find((b) => b.id === id)?.nome ?? id;
  const ativas = mine.filter((d) => ['aceita', 'retirado', 'a_caminho'].includes(d.status));
  const concluidas = mine.filter((d) => ['entregue', 'cancelado'].includes(d.status));
  // Ganhos (§8.14): o app não tem modelo de taxa por entrega — não há
  // valor em R$ a mostrar (o total do pedido é do comércio, não do
  // motoboy). O cartão azul mostra contagens reais: entregas concluídas
  // hoje e na semana. Quando existir taxa de entrega por pedido, o
  // cartão passa a mostrar os ganhos em R$.
  const hoje = new Date().toDateString();
  const semanaInicio = new Date();
  semanaInicio.setDate(semanaInicio.getDate() - 7);
  const entregues = mine.filter((d) => d.status === 'entregue' && d.entregue_em);
  const concluidasHoje = entregues.filter((d) => d.entregue_em && new Date(d.entregue_em).toDateString() === hoje).length;
  const concluidasSemana = entregues.filter((d) => d.entregue_em && new Date(d.entregue_em) >= semanaInicio).length;
  const listaMinhas = tab === 'a_caminho' ? ativas : concluidas;

  async function handleClaim(deliveryId: string) {
    setError(null);
    setInfo(null);
    setBusyId(deliveryId);
    try {
      await repo().claimDelivery(deliveryId);
      setInfo('Entrega aceita — ela agora é sua. Retire no comércio e atualize o status.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível aceitar a entrega.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdvance(deliveryId: string, next: DeliveryStatus) {
    setError(null);
    setInfo(null);
    setBusyId(deliveryId);
    try {
      await repo().updateDeliveryStatus(deliveryId, next);
      setInfo(`Entrega atualizada: ${DELIVERY_STATUS_LABELS[next]}.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar a entrega.');
    } finally {
      setBusyId(null);
    }
  }

  /** Retirada confirmada com o código de 4 dígitos (o servidor confere). */
  async function handleConfirmPickup(d: Delivery) {
    const codigo = (codigos[d.id] ?? '').trim();
    if (!/^[0-9]{4}$/.test(codigo)) {
      setError('Digite o código de 4 dígitos da entrega.');
      return;
    }
    setError(null);
    setInfo(null);
    setBusyId(d.id);
    try {
      await repo().confirmPickup(d.id, codigo);
      setInfo('Retirada confirmada — o pedido está com você. Atualize para “A caminho” quando sair.');
      setCodigos((prev) => ({ ...prev, [d.id]: '' }));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível confirmar a retirada — confira o código.');
    } finally {
      setBusyId(null);
    }
  }

  /** Entrega confirmada com o código de 4 dígitos (o servidor confere). */
  async function handleConfirmDelivery(d: Delivery) {
    const codigo = (codigos[d.id] ?? '').trim();
    if (!/^[0-9]{4}$/.test(codigo)) {
      setError('Digite o código de 4 dígitos da entrega.');
      return;
    }
    setError(null);
    setInfo(null);
    setBusyId(d.id);
    try {
      await repo().confirmDelivery(d.id, codigo);
      setInfo('Entrega confirmada — pedido entregue. Obrigado!');
      setCodigos((prev) => ({ ...prev, [d.id]: '' }));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível confirmar a entrega — confira o código com o cliente.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSendPosition(delivery: Delivery) {
    setError(null);
    setInfo(null);
    if (!('geolocation' in navigator)) {
      setError('Este aparelho/navegador não tem geolocalização — a posição não pode ser enviada.');
      return;
    }
    setBusyId(delivery.id);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await repo().sendCourierLocation(
            delivery.id,
            courierId,
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy,
          );
          setInfo('Posição enviada — o cliente vê a moto se movendo no mapa.');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Não foi possível enviar a posição.');
        } finally {
          setBusyId(null);
        }
      },
      () => {
        setError('Permita a localização do aparelho para enviar sua posição durante a entrega.');
        setBusyId(null);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function handleToggleDisponivel() {
    setError(null);
    try {
      await repo().setCourierAvailable(courierId, !courierDisponivel);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível mudar a disponibilidade.');
    }
  }

  return (
    <>
      <SectionTitle title="Painel do motoboy" sub="Suas entregas e o pool da cidade" />
      {error ? <p className="form-error" style={{ marginTop: 12 }}>{error}</p> : null}
      {info ? <p className="form-ok" style={{ marginTop: 12 }}>{info}</p> : null}

      {courier.status === 'aprovado' ? (
        <div className="earnings-card" style={{ marginTop: 12 }}>
          <div className="label">Entregas concluídas</div>
          <div className="num">{concluidasHoje}</div>
          <p className="sub">
            {concluidasSemana} na semana · {entregues.length} no total
          </p>
        </div>
      ) : null}

      <div className="card courier-card" data-status={courier.status} style={{ marginTop: 12 }}>
        <strong>{courier.nome}</strong>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          {courier.veiculo ? COURIER_VEHICLE_LABELS[courier.veiculo] : 'Veículo não informado'}
          {courier.placa ? ` · placa ${courier.placa}` : ''}
          {' · '}
          <span className={`badge ${courierBadge(courier.status)}`}>
            {COURIER_STATUS_LABELS[courier.status]}
          </span>
        </p>
        {courier.status === 'aprovado' ? (
          <div style={{ marginTop: 10 }}>
            <AvailabilitySwitch
              disponivel={courier.disponivel}
              onToggle={() => void handleToggleDisponivel()}
            />
          </div>
        ) : (
          <p className="meta" style={{ margin: '10px 0 0' }}>
            Seu cadastro está {COURIER_STATUS_LABELS[courier.status].toLowerCase()} — quando o admin
            aprovar, as entregas do pool aparecem aqui.
          </p>
        )}
      </div>

      {courier.status === 'aprovado' ? (
        <>
          <div className="tabs" style={{ marginTop: 20 }} role="tablist" aria-label="Entregas">
            <button type="button" className="tab" role="tab" aria-selected={tab === 'disponiveis'} onClick={() => setTab('disponiveis')}>
              Disponíveis ({pool.length})
            </button>
            <button type="button" className="tab" role="tab" aria-selected={tab === 'a_caminho'} onClick={() => setTab('a_caminho')}>
              A caminho ({ativas.length})
            </button>
            <button type="button" className="tab" role="tab" aria-selected={tab === 'concluidas'} onClick={() => setTab('concluidas')}>
              Concluídas ({concluidas.length})
            </button>
          </div>
          {tab === 'disponiveis' ? (
            pool.length === 0 ? (
              <EmptyState
                icon={<IconMoto className="icon" />}
                title="Nada esperando agora."
                text="Quando um comércio solicitar um motoboy do pool, a entrega aparece aqui — e você recebe a notificação (com som)."
              />
            ) : (
              pool.map((d) => (
              <article key={d.id} className="card" aria-label={`Entrega ${d.id}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong>{businessName(d.business_id)}</strong>
                  <span className={`badge ${deliveryBadge(d.status)}`}>{DELIVERY_STATUS_LABELS[d.status]}</span>
                </div>
                <p className="meta" style={{ margin: '6px 0 0' }}>
                  Pedido {d.order_id}
                  {orders[d.order_id] ? ` · total ${formatCents(orders[d.order_id].total_centavos)}` : ''}
                  {orders[d.order_id]?.entrega ? ` · ${orders[d.order_id].entrega}` : ''}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  style={{ marginTop: 12 }}
                  disabled={busyId === d.id || !courier.disponivel}
                  onClick={() => void handleClaim(d.id)}
                >
                  {busyId === d.id ? 'Aceitando…' : courier.disponivel ? 'Aceitar esta entrega' : 'Ligue a disponibilidade para aceitar'}
                </button>
              </article>
            ))
          )
          ) : listaMinhas.length === 0 ? (
            <EmptyState
              icon={<IconMoto className="icon" />}
              title={tab === 'a_caminho' ? 'Nenhuma entrega sua ainda.' : 'Nenhuma entrega concluída ainda.'}
              text={
                tab === 'a_caminho'
                  ? 'Aceite uma entrega do pool acima — ela aparece aqui para você atualizar o status.'
                  : 'Quando você concluir uma entrega, ela aparece aqui.'
              }
            />
          ) : (
            listaMinhas.map((d) => {
              const next = NEXT_DELIVERY_STATUS[d.status];
              const isActive = ['aceita', 'retirado', 'a_caminho'].includes(d.status);
              return (
                <article key={d.id} className="card" aria-label={`Entrega ${d.id}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{businessName(d.business_id)}</strong>
                    <span className={`badge ${deliveryBadge(d.status)}`}>
                      {DELIVERY_STATUS_LABELS[d.status]}
                    </span>
                  </div>
                  <p className="meta" style={{ margin: '6px 0 0' }}>
                    Pedido {d.order_id} · {d.tipo === 'pool' ? 'pool' : 'entregador próprio'}
                    {orders[d.order_id] ? ` · total ${formatCents(orders[d.order_id].total_centavos)}` : ''}
                    {orders[d.order_id]?.entrega ? ` · ${orders[d.order_id].entrega}` : ''}
                  </p>
                  {/* Código de 4 dígitos: o cliente e o comércio veem o mesmo.
                      Na retirada, o comércio confirma com você; na entrega,
                      o cliente mostra o código dele — você digita aqui e o
                      servidor confere. */}
                  {d.codigo_retirada && d.status !== 'cancelado' && d.status !== 'entregue' ? (
                    <p style={{ margin: '8px 0 0' }}>
                      Código da entrega: <strong style={{ letterSpacing: '0.2em' }}>{d.codigo_retirada}</strong>
                      <span className="meta"> — confirme a retirada e a entrega digitando este código abaixo.</span>
                    </p>
                  ) : null}
                  <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    {next ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ flex: 1 }}
                        disabled={busyId === d.id}
                        onClick={() => void handleAdvance(d.id, next)}
                      >
                        Avançar: {DELIVERY_STATUS_LABELS[next]}
                      </button>
                    ) : null}
                    {isActive ? (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ flex: 1 }}
                        disabled={busyId === d.id}
                        onClick={() => void handleSendPosition(d)}
                      >
                        Enviar minha posição (GPS)
                      </button>
                    ) : null}
                  </div>
                  {d.status === 'aceita' ? (
                    <div style={{ marginTop: 12 }}>
                      <label className="form" htmlFor={`cod-ret-${d.id}`}>
                        Código de 4 dígitos (retirada no comércio)
                        <input
                          id={`cod-ret-${d.id}`}
                          value={codigos[d.id] ?? ''}
                          onChange={(e) => setCodigos((prev) => ({ ...prev, [d.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                          placeholder="0000"
                          inputMode="numeric"
                          maxLength={4}
                          autoComplete="off"
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-secondary btn-block"
                        style={{ marginTop: 8 }}
                        disabled={busyId === d.id}
                        onClick={() => void handleConfirmPickup(d)}
                      >
                        Confirmar retirada com o código
                      </button>
                    </div>
                  ) : null}
                  {d.status === 'a_caminho' ? (
                    <div style={{ marginTop: 12 }}>
                      <label className="form" htmlFor={`cod-ent-${d.id}`}>
                        Código de 4 dígitos (entrega ao cliente)
                        <input
                          id={`cod-ent-${d.id}`}
                          value={codigos[d.id] ?? ''}
                          onChange={(e) => setCodigos((prev) => ({ ...prev, [d.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                          placeholder="0000"
                          inputMode="numeric"
                          maxLength={4}
                          autoComplete="off"
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-secondary btn-block"
                        style={{ marginTop: 8 }}
                        disabled={busyId === d.id}
                        onClick={() => void handleConfirmDelivery(d)}
                      >
                        Confirmar entrega com o código
                      </button>
                      <p className="meta" style={{ margin: '8px 0 0' }}>
                        Peça o código ao cliente na porta — ele vê no detalhe do pedido dele.
                      </p>
                    </div>
                  ) : null}
                  {isActive ? (
                    <p className="meta" style={{ margin: '8px 0 0' }}>
                      Envie sua posição durante a entrega — o cliente acompanha a moto no
                      mapa. A posição é apagada quando a entrega termina.
                    </p>
                  ) : null}
                </article>
              );
            })
          )}
        </>
      ) : null}
    </>
  );
}

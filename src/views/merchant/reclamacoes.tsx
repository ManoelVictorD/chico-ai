// Reclamações e cupons do painel do comerciante.
// Extraído de MerchantPanelView.tsx (monolito >800 linhas, A89/A107)
// sem mudar comportamento — mesmos componentes, mesmas props.

import { useState } from 'react';
import { repo } from '../../api/directory';
import { formatCents } from '../../lib/money';
import { COMPLAINT_CATEGORY_LABELS, COMPLAINT_RESOLUTION_LABELS, COMPLAINT_STATUS_LABELS, type Business, type Complaint, type ComplaintResolutionOption, type Coupon, type Order } from '../../lib/types';
import { complaintBadge, EmptyState } from '../../components/ui';
import { IconChat, IconTag } from '../../components/icons';
import { ComplaintEvents } from '../OrdersView';

export function ComplaintsTab({
  business,
  complaints,
  coupons,
  orders,
  onChanged,
}: {
  business: Business;
  complaints: Complaint[];
  coupons: Coupon[];
  orders: Order[];
  onChanged: () => void;
}) {
  const [optionsById, setOptionsById] = useState<Record<string, ComplaintResolutionOption[]>>({});
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [opcao, setOpcao] = useState<ComplaintResolutionOption>('cupom_desconto');
  const [mensagem, setMensagem] = useState('');
  const [comprovante, setComprovante] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const orderById = new Map(orders.map((o) => [o.id, o]));
  const abertas = complaints.filter((c) => c.status !== 'resolvida');
  const resolvidas = complaints.filter((c) => c.status === 'resolvida');

  async function handleResponder(c: Complaint) {
    setError(null);
    setRespondingId(c.id);
    setOpcao('cupom_desconto');
    setMensagem('');
    if (!optionsById[c.id]) {
      try {
        const opts = await repo().complaintOptions(c.categoria);
        setOptionsById((prev) => ({ ...prev, [c.id]: opts }));
        if (opts.length > 0) setOpcao(opts[0]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível carregar as opções de resolução.');
        setRespondingId(null);
      }
    }
  }

  async function handleResolve(c: Complaint) {
    setBusyId(c.id);
    setError(null);
    try {
      await repo().resolveComplaint(c.id, opcao, mensagem.trim() || null, null);
      setRespondingId(null);
      setMensagem('');
      setInfo(
        opcao === 'devolver_valor'
          ? 'Resolução registrada: devolução do valor — aguarda o cliente aceitar. Quando ele aceitar, execute o estorno e confirme aqui.'
          : 'Reclamação resolvida — o cliente foi avisado.',
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível resolver a reclamação.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmRefund(c: Complaint) {
    setBusyId(c.id);
    setError(null);
    try {
      await repo().confirmRefundSent(c.id, comprovante.trim() || null);
      setComprovante('');
      setInfo('Devolução confirmada como executada — o pedido foi para “Reembolsado”.');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível confirmar a devolução.');
    } finally {
      setBusyId(null);
    }
  }

  if (complaints.length === 0) {
    return (
      <div style={{ marginTop: 12 }}>
        <EmptyState
          icon={<IconChat className="icon" />}
          title="Nenhuma reclamação."
          text="Quando um cliente reclamar de um pedido, aparece aqui — e você resolve escolhendo entre as opções da categoria. Responda em até 2 horas: depois disso, o app aplica a resposta padrão."
        />
      </div>
    );
  }

  function renderComplaint(c: Complaint) {
    const cupom = c.cupom_id ? (coupons.find((cp) => cp.id === c.cupom_id) ?? null) : null;
    const order = orderById.get(c.order_id);
    const opts = optionsById[c.id] ?? [];
    const podeConfirmarDevolucao =
      c.status === 'aguardando_consentimento' && c.consentimento_cliente && c.devolucao_status === 'pendente';
    return (
      <article key={c.id} className="card" style={{ marginTop: 8 }} aria-label={`Reclamação ${c.id}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong>
            {COMPLAINT_CATEGORY_LABELS[c.categoria]} · Pedido {c.order_id}
          </strong>
          <span className={`badge ${complaintBadge(c.status)}`}>{COMPLAINT_STATUS_LABELS[c.status]}</span>
        </div>
        <p className="meta" style={{ margin: '6px 0 0' }}>
          Aberta em {new Date(c.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
          {' · responder até '}
          {new Date(c.prazo_resposta_ate).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
          {order ? ` · total do pedido: ${formatCents(order.total_centavos)}` : ''}
          {c.reaberturas > 0 ? ' · reaberta pelo cliente (única)' : ''}
        </p>
        <p style={{ margin: '8px 0 0' }}>{c.descricao}</p>
        {c.foto_url ? (
          <p style={{ margin: '8px 0 0' }}>
            <a href={c.foto_url} target="_blank" rel="noopener noreferrer">
              Ver a foto enviada pelo cliente
            </a>
          </p>
        ) : null}
        {c.resolucao_opcao ? (
          <p style={{ margin: '8px 0 0' }}>
            Sua resolução: <strong>{COMPLAINT_RESOLUTION_LABELS[c.resolucao_opcao]}</strong>
            {c.resolucao_mensagem ? ` — ${c.resolucao_mensagem}` : ''}
            {c.resolucao_por === 'padrao' ? ' (resposta padrão — o prazo de 2h passou)' : ''}
          </p>
        ) : null}
        {cupom ? (
          <p style={{ margin: '8px 0 0' }}>
            Cupom gerado para o cliente: <strong>{cupom.codigo}</strong>
            {cupom.tipo === 'percentual' && cupom.valor_percentual !== null
              ? ` (${cupom.valor_percentual}% de desconto)`
              : cupom.valor_centavos !== null
                ? ` (${formatCents(cupom.valor_centavos)})`
                : ''}
            {' · válido até '}
            {new Date(cupom.validade).toLocaleDateString('pt-BR')}
          </p>
        ) : null}
        {c.devolucao_valor_centavos !== null && c.devolucao_valor_centavos > 0 ? (
          <p style={{ margin: '8px 0 0' }}>
            Devolução: <strong>{formatCents(c.devolucao_valor_centavos)}</strong>
            {c.devolucao_forma ? ` via ${c.devolucao_forma === 'pix' ? 'Pix' : 'estorno no cartão'}` : ''}
            {c.consentimento_cliente ? ' · cliente aceitou' : ' · aguardando o cliente aceitar'}
            {c.devolucao_status === 'executada' ? ' · executada' : ''}
          </p>
        ) : null}

        {podeConfirmarDevolucao ? (
          <div style={{ marginTop: 12, borderTop: '1px solid var(--color-outline-variant)', paddingTop: 10 }}>
            <p style={{ margin: '0 0 8px' }}>
              <strong>O cliente aceitou a devolução.</strong> Execute o estorno
              {c.devolucao_forma === 'pix' ? ' via Pix' : ' no Mercado Pago'} e confirme aqui — o pedido vai para “Reembolsado”.
            </p>
            <label className="form" htmlFor={`comp-${c.id}`}>
              Comprovante (opcional)
              <input
                id={`comp-${c.id}`}
                value={comprovante}
                onChange={(e) => setComprovante(e.target.value)}
                placeholder="Ex.: id do estorno ou comprovante do Pix"
                maxLength={120}
              />
            </label>
            <button type="button" className="btn btn-primary" style={{ marginTop: 8 }} disabled={busyId === c.id} onClick={() => void handleConfirmRefund(c)}>
              Confirmar devolução executada
            </button>
          </div>
        ) : null}

        {c.status !== 'resolvida' && respondingId !== c.id ? (
          <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => void handleResponder(c)}>
            Responder (escolher a resolução)
          </button>
        ) : null}

        {respondingId === c.id ? (
          <form
            className="form"
            style={{ marginTop: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              void handleResolve(c);
            }}
            noValidate
          >
            <label htmlFor={`res-opcao-${c.id}`}>Resolução *</label>
            <select id={`res-opcao-${c.id}`} value={opcao} onChange={(e) => setOpcao(e.target.value as ComplaintResolutionOption)}>
              {opts.map((o) => (
                <option key={o} value={o}>
                  {COMPLAINT_RESOLUTION_LABELS[o]}
                </option>
              ))}
            </select>
            {opcao === 'devolver_valor' ? (
              <p className="meta" style={{ margin: '4px 0 0' }}>
                A devolução é do valor exato do item (o servidor calcula) e só
                acontece com o consentimento dos dois: o cliente precisa aceitar
                antes de você executar o estorno.
              </p>
            ) : null}
            <label htmlFor={`res-msg-${c.id}`}>Mensagem para o cliente (opcional)</label>
            <textarea
              id={`res-msg-${c.id}`}
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              placeholder="Ex.: desculpe o transtorno — o item segue de novo hoje"
              maxLength={500}
              rows={2}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busyId === c.id}>
                {busyId === c.id ? 'Resolvendo…' : 'Resolver reclamação'}
              </button>
              <button type="button" className="btn btn-text" onClick={() => setRespondingId(null)}>
                Cancelar
              </button>
            </div>
          </form>
        ) : null}

        <ComplaintEvents complaintId={c.id} />
      </article>
    );
  }

  return (
    <div style={{ marginTop: 12 }}>
      {error ? <p className="form-error">{error}</p> : null}
      {info ? <p className="form-ok">{info}</p> : null}
      <p className="meta" style={{ margin: '0 0 12px' }}>
        Você decide a resolução — o Manoel nunca media. Se não responder em 2
        horas, o app aplica a opção padrão (a mais favorável ao cliente).
        Comércio: {business.nome}.
      </p>
      {abertas.length > 0 ? (
        <>
          <h3 className="subsection-title" style={{ marginBottom: 4 }}>Aguardando sua resposta ({abertas.length})</h3>
          {abertas.map(renderComplaint)}
        </>
      ) : null}
      {resolvidas.length > 0 ? (
        <>
          <h3 className="subsection-title" style={{ marginTop: 16, marginBottom: 4 }}>Resolvidas ({resolvidas.length})</h3>
          {resolvidas.map(renderComplaint)}
        </>
      ) : null}
    </div>
  );
}

/** Cupons emitidos pelo comércio: o que foi emitido, o que já foi usado e o
 *  custo real (descontos já concedidos nos pedidos). O cupom nunca retira
 *  dinheiro de ninguém — é um desconto no próximo pedido, pago com a margem
 *  futura do comércio. */

export function CouponsTab({ coupons, orders }: { coupons: Coupon[]; orders: Order[] }) {
  const concedido = orders.reduce((acc, o) => acc + (o.desconto_centavos ?? 0), 0);
  const pedidosComCupom = orders.filter((o) => o.cupom_codigo).length;
  const ativos = coupons.filter((c) => c.status === 'ativo');
  const usados = coupons.filter((c) => c.status === 'usado');
  const emitidoFixo = ativos.reduce((acc, c) => acc + (c.tipo === 'fixo' ? (c.valor_centavos ?? 0) : 0), 0);

  return (
    <div style={{ marginTop: 12 }}>
      <div className="card">
        <p style={{ margin: 0 }}>
          Descontos já concedidos via cupom: <strong>{formatCents(concedido)}</strong> em {pedidosComCupom} pedido(s).
        </p>
        <p className="meta" style={{ margin: '6px 0 0' }}>
          Cupons ativos: {ativos.length} · usados: {usados.length} · valor fixo ainda ativo para resgatar: {formatCents(emitidoFixo)}
          {ativos.some((c) => c.tipo === 'percentual') ? ' (além dos de % — o valor deles depende do pedido)' : ''}.
        </p>
      </div>
      {coupons.length === 0 ? (
        <div style={{ marginTop: 12 }}>
          <EmptyState
            icon={<IconTag className="icon" />}
            title="Nenhum cupom emitido ainda."
            text="Cupons nascem quando você resolve uma reclamação com cupom de desconto — o cliente recebe o código e usa no próximo pedido."
          />
        </div>
      ) : (
        <div style={{ marginTop: 12 }}>
          {coupons.map((c) => (
            <article key={c.id} className="card" aria-label={`Cupom ${c.codigo}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ letterSpacing: '0.05em' }}>{c.codigo}</strong>
                <span className={`badge ${c.status === 'ativo' ? 'badge-success' : 'badge-closed'}`}>{c.status}</span>
              </div>
              <p style={{ margin: '8px 0 0' }}>
                {c.tipo === 'percentual' && c.valor_percentual !== null
                  ? `${c.valor_percentual}% de desconto`
                  : c.valor_centavos !== null
                    ? formatCents(c.valor_centavos)
                    : 'Desconto'}
              </p>
              <p className="meta" style={{ margin: '4px 0 0' }}>
                Válido até {new Date(c.validade).toLocaleDateString('pt-BR')}
                {c.usado_em ? ` · usado em ${new Date(c.usado_em).toLocaleDateString('pt-BR')}` : ''}
                {c.complaint_id ? ' · gerado por uma reclamação resolvida' : ''}
                {c.order_id_origem ? ` · pedido de origem ${c.order_id_origem}` : ''}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

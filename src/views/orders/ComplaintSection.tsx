// Seção de reclamação do detalhe do pedido.
// Extraído de OrdersView.tsx (monolito >800 linhas, A89/A107)
// sem mudar comportamento.

import { useState } from 'react';
import { repo } from '../../api/directory';
import { formatCents } from '../../lib/money';
import { COMPLAINT_CATEGORY_LABELS, COMPLAINT_RESOLUTION_LABELS, COMPLAINT_STATUS_LABELS, type Complaint, type ComplaintCategory, type Coupon, type Order } from '../../lib/types';
import { complaintBadge, SectionTitle } from '../../components/ui';
import { COMPLAINT_ABERTA, ComplaintEvents, formatarData, valorCupom } from './shared';

export function ComplaintSection({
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

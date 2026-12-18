// Utilitários, linha do tempo e eventos de reclamação dos pedidos.
// Extraído de OrdersView.tsx (monolito >800 linhas, A89/A107)
// sem mudar comportamento.

import { useEffect, useState } from 'react';
import { repo } from '../../api/directory';
import { formatCents } from '../../lib/money';
import { type Complaint, type ComplaintEvent, type Coupon, type OrderStatus, type OrderStatusHistory } from '../../lib/types';
import { IconCheck } from '../../components/icons';

export const COMPLAINT_ABERTA: Complaint['status'][] = ['aberta', 'em_analise', 'aguardando_consentimento', 'reaberta'];

export function formatarData(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function valorCupom(c: Coupon): string {
  if (c.tipo === 'percentual' && c.valor_percentual !== null) return `${c.valor_percentual}% de desconto`;
  if (c.tipo === 'fixo' && c.valor_centavos !== null) return formatCents(c.valor_centavos);
  return 'Desconto';
}

/* Linha do tempo do pedido (§8.10): 5 nós (Pedido feito → Confirmado →
 * Em preparo → Saiu para entrega → Entregue). Concluído = círculo verde
 * com check; atual = círculo azul com ponto pulsante céu; futuro =
 * cinza. O progresso vem do status atual + do histórico (o maior passo
 * alcançado); cancelado deixa todos os nós futuros + aviso. */

export const TIMELINE_STEPS: { status: OrderStatus; rotulo: string }[] = [
  { status: 'enviado', rotulo: 'Pedido feito' },
  { status: 'confirmado', rotulo: 'Confirmado' },
  { status: 'preparando', rotulo: 'Em preparo' },
  { status: 'a_caminho', rotulo: 'Saiu para entrega' },
  { status: 'entregue', rotulo: 'Entregue' },
];

export function indicePasso(s: string): number {
  return TIMELINE_STEPS.findIndex((p) => p.status === s);
}

export function OrderTimeline({ status, history }: { status: OrderStatus; history: OrderStatusHistory[] }) {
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

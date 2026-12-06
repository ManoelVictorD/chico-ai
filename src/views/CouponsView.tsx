// Meus cupons — os cupons de desconto do cliente (gerados como resolução
// de reclamação ou por outras ações do comércio). Cada cupom mostra o valor,
// a validade e o uso. O cupom é aplicado digitando o código no carrinho,
// na hora de fechar o pedido — o servidor valida tudo (nunca confie no
// que o cliente digitou sem validar).

import { useEffect, useState } from 'react';
import type { AuthUser } from '../api/auth';
import { repo } from '../api/directory';
import { formatCents } from '../lib/money';
import type { Business, Coupon } from '../lib/types';
import { IconTag } from '../components/icons';
import { EmptyState, SectionTitle } from '../components/ui';

const COUPON_STATUS_LABELS: Record<Coupon['status'], string> = {
  ativo: 'Ativo — pode usar',
  usado: 'Usado',
  expirado: 'Expirado',
  cancelado: 'Cancelado',
};

function valorCupom(c: Coupon): string {
  if (c.tipo === 'percentual' && c.valor_percentual !== null) return `${c.valor_percentual}% de desconto`;
  if (c.tipo === 'fixo' && c.valor_centavos !== null) return formatCents(c.valor_centavos);
  return 'Desconto';
}

export function CouponsView({
  user,
  businesses,
  onGoToAccount,
}: {
  user: AuthUser | null;
  businesses: Business[];
  onGoToAccount: () => void;
}) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  /* "Usar cupom": copia o código e leva ao carrinho, onde o código é
   * colado no campo de cupom — o servidor valida na confirmação. */
  async function handleUseCoupon(c: Coupon) {
    try {
      await navigator.clipboard.writeText(c.codigo);
      setCopiedId(c.id);
      window.setTimeout(() => setCopiedId((v) => (v === c.id ? null : v)), 3000);
    } catch {
      window.prompt('Copie o código do cupom:', c.codigo);
    }
    window.location.assign('#/carrinho');
  }

  useEffect(() => {
    // Sem login não há o que carregar — a tela mostra o convite para entrar.
    if (!user) return;
    let vivo = true;
    repo()
      .listMyCoupons()
      .then((list) => {
        if (vivo) setCoupons(list);
      })
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : 'Não foi possível carregar seus cupons.');
      })
      .finally(() => {
        if (vivo) setLoading(false);
      });
    return () => {
      vivo = false;
    };
  }, [user]);

  const businessName = (id: string | null) =>
    id ? (businesses.find((b) => b.id === id)?.nome ?? 'Comércio') : 'Qualquer comércio';

  return (
    <>
      <SectionTitle title="Meus cupons" sub="Descontos para usar nos próximos pedidos" />
      {!user ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>Entre com sua conta para ver seus cupons.</p>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToAccount}>
            Entrar com minha conta
          </button>
        </div>
      ) : loading ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      ) : error ? (
        <p className="form-error" style={{ marginTop: 12 }}>{error}</p>
      ) : coupons.length === 0 ? (
        <div style={{ marginTop: 12 }}>
          <EmptyState
            icon={<IconTag className="icon" />}
            title="Nenhum cupom ainda."
            text="Quando um comércio resolver uma reclamação com cupom (ou te der um desconto), ele aparece aqui — com o código, o valor e a validade."
          />
        </div>
      ) : (
        <div style={{ marginTop: 12 }}>
          <p className="meta" style={{ margin: '0 0 12px' }}>
            Para usar, digite o código no carrinho antes de confirmar o pedido. Um cupom vale para um pedido.
          </p>
          {coupons.map((c) => (
            <article key={c.id} className="card coupon-card" aria-label={`Cupom ${c.codigo}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong className="coupon-code">{c.codigo}</strong>
                <span className={`badge ${c.status === 'ativo' ? 'badge-coupon' : 'badge-closed'}`}>
                  {COUPON_STATUS_LABELS[c.status]}
                </span>
              </div>
              <p style={{ margin: '8px 0 0' }}>
                {valorCupom(c)} · {businessName(c.business_id)}
              </p>
              <p className="meta" style={{ margin: '4px 0 0' }}>
                Válido até {new Date(c.validade).toLocaleDateString('pt-BR')}
                {c.usado_em ? ` · usado em ${new Date(c.usado_em).toLocaleDateString('pt-BR')}` : ''}
                {c.complaint_id ? ' · gerado por uma reclamação resolvida' : ''}
              </p>
              {c.status === 'ativo' ? (
                <button type="button" className="btn btn-gold btn-block" style={{ marginTop: 12 }} onClick={() => void handleUseCoupon(c)}>
                  {copiedId === c.id ? 'Código copiado — cole no carrinho' : 'Usar cupom'}
                </button>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </>
  );
}

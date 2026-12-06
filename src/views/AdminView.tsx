// Admin — moderação dos cadastros + métricas do app.
// No modo local, este aparelho É o admin (o app nasce com o admin no
// aparelho de quem opera a cidade). No modo Supabase, só entra quem tem
// role='admin' (o App verifica antes de abrir esta tela).

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import type { RepoStats } from '../api/repository';
import { formatCents } from '../lib/money';
import { MONETIZACAO } from '../lib/config';
import type { Business, MerchantRegistration } from '../lib/types';
import { EmptyState, SectionTitle } from '../components/ui';

export function AdminView({ onOpenBusiness }: { onOpenBusiness: (id: string) => void }) {
  const [pending, setPending] = useState<Business[]>([]);
  const [registrations, setRegistrations] = useState<MerchantRegistration[]>([]);
  const [stats, setStats] = useState<RepoStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [p, r, s] = await Promise.all([
        repo().listPendingBusinesses(),
        repo().listPendingRegistrations(),
        repo().getStats(),
      ]);
      setPending(p);
      setRegistrations(r);
      setStats(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o admin.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleApprove(id: string) {
    try {
      await repo().approveBusiness(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível aprovar.');
    }
  }

  async function handleReject(id: string) {
    if (!rejectReason.trim()) {
      setError('Informe o motivo da rejeição (o comerciante vai saber por quê).');
      return;
    }
    try {
      await repo().rejectBusiness(id, rejectReason.trim());
      setRejectFor(null);
      setRejectReason('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível rejeitar.');
    }
  }

  const regByBusiness = new Map(registrations.map((r) => [r.business_id, r]));

  return (
    <>
      <SectionTitle title="Admin — moderação" sub="Aprove cadastros e acompanhe o app" />

      {error ? <p className="form-error" style={{ marginTop: 12 }}>{error}</p> : null}

      {stats ? (
        <div className="stat-grid" style={{ marginTop: 12 }}>
          <div className="stat">
            <div className="num">{stats.totalAtivos}</div>
            <div className="label">comércios no ar</div>
          </div>
          <div className="stat">
            <div className="num">{stats.totalPendentes}</div>
            <div className="label">aguardando aprovação</div>
          </div>
          <div className="stat">
            <div className="num">{stats.totalPedidos}</div>
            <div className="label">pedidos feitos</div>
          </div>
          <div className="stat">
            <div className="num">{stats.totalOfertasAtivas}</div>
            <div className="label">ofertas ativas</div>
          </div>
          <div className="stat">
            <div className="num">{formatCents(stats.totalComissoesCentavos)}</div>
            <div className="label">comissões acumuladas</div>
          </div>
          <div className="stat">
            <div className="num">{stats.totalCliquesWhatsapp}</div>
            <div className="label">cliques no WhatsApp</div>
          </div>
        </div>
      ) : null}

      <div className="card" style={{ marginTop: 12 }}>
        <h3 className="section-title" style={{ marginBottom: 8 }}>Monetização</h3>
        <p className="meta" style={{ margin: 0 }}>
          Modelo atual: <strong>{MONETIZACAO.tipo === 'a_definir' ? 'a definir (sem cobrança por enquanto)' : MONETIZACAO.tipo}</strong>
          {MONETIZACAO.tipo === 'assinatura_mensal' && MONETIZACAO.valor_mensal_centavos
            ? ` — ${formatCents(MONETIZACAO.valor_mensal_centavos)}/mês por comerciante`
            : ''}
          {MONETIZACAO.tipo === 'comissao_por_pedido' && MONETIZACAO.comissao_percentual
            ? ` — ${MONETIZACAO.comissao_percentual}% por pedido`
            : ''}
        </p>
        <p className="meta" style={{ margin: '8px 0 0' }}>
          O valor e o modelo são decididos pelo Manoel (nunca pelo app sozinho) e
          mudam na configuração — nunca no código.
        </p>
      </div>

      <h3 className="section-title" style={{ marginTop: 20, marginBottom: 8 }}>
        Cadastros aguardando aprovação ({pending.length})
      </h3>
      {loading ? (
        <div className="card">
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      ) : pending.length === 0 ? (
        <EmptyState title="Nada pendente." text="Os novos cadastros de comerciantes aparecem aqui para aprovar ou rejeitar." />
      ) : (
        pending.map((b) => {
          const reg = regByBusiness.get(b.id);
          return (
            <article key={b.id} className="card" aria-label={`Cadastro de ${b.nome}`}>
              <strong>{b.nome}</strong>
              <p className="meta" style={{ margin: '4px 0 0' }}>
                {b.categoria_id}
                {b.bairro ? ` · ${b.bairro}` : ''}
                {b.endereco ? ` · ${b.endereco}` : ''}
              </p>
              {b.descricao ? <p className="meta" style={{ margin: '4px 0 0' }}>{b.descricao}</p> : null}
              <p className="meta" style={{ margin: '4px 0 0' }}>
                Contato: {b.whatsapp ?? b.telefone ?? 'não informado'}
                {reg?.nome_contato ? ` · por ${reg.nome_contato}` : ''}
                {reg?.categoria_sugerida ? ` · tipo sugerido: ${reg.categoria_sugerida}` : ''}
                {b.pix_chave ? ` · Pix: ${b.pix_chave}` : ' · sem Pix'}
              </p>
              <p className="meta" style={{ margin: '4px 0 0' }}>
                Fonte: {b.fonte ?? 'cadastro do comerciante'}
              </p>
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => void handleApprove(b.id)}>
                  Aprovar e publicar
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => onOpenBusiness(b.id)}>
                  Ver cadastro
                </button>
                {rejectFor === b.id ? (
                  <div style={{ flexBasis: '100%' }}>
                    <label className="form" htmlFor={`rej-${b.id}`}>
                      Motivo da rejeição *
                      <input
                        id={`rej-${b.id}`}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Ex.: endereço incompleto — pedir confirmação"
                      />
                    </label>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <button type="button" className="btn btn-danger" style={{ flex: 1 }} onClick={() => void handleReject(b.id)}>
                        Confirmar rejeição
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => { setRejectFor(null); setRejectReason(''); }}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="btn btn-danger" onClick={() => setRejectFor(b.id)}>
                    Rejeitar
                  </button>
                )}
              </div>
            </article>
          );
        })
      )}
    </>
  );
}

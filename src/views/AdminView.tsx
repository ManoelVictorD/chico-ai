// Admin — moderação dos cadastros + métricas do app.
// Só entra quem tem role='admin' (o App verifica antes de abrir esta tela).

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import type { RepoStats } from '../api/repository';
import { formatCents } from '../lib/money';
import { MONETIZACAO } from '../lib/config';
import {
  iniciarInscricaoMfa,
  listarFatoresMfa,
  removerFatorMfa,
  verificarInscricaoMfa,
  type MfaEnrollment,
  type TotpFactor,
} from '../lib/mfa';
import { COURIER_STATUS_LABELS, COURIER_VEHICLE_LABELS, type Business, type Courier, type MerchantRegistration } from '../lib/types';
import { EmptyState, SectionTitle } from '../components/ui';

export function AdminView({ onOpenBusiness }: { onOpenBusiness: (id: string) => void }) {
  const [pending, setPending] = useState<Business[]>([]);
  const [registrations, setRegistrations] = useState<MerchantRegistration[]>([]);
  const [stats, setStats] = useState<RepoStats | null>(null);
  const [pendingCouriers, setPendingCouriers] = useState<Courier[]>([]);
  const [allCouriers, setAllCouriers] = useState<Courier[]>([]);
  const [activeBusinesses, setActiveBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [linkFor, setLinkFor] = useState<Record<string, string>>({});

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [p, r, s, pc, ac, ab] = await Promise.all([
        repo().listPendingBusinesses(),
        repo().listPendingRegistrations(),
        repo().getStats(),
        repo().listPendingCouriers(),
        repo().listAllCouriers(),
        repo().listActiveBusinesses(),
      ]);
      setPending(p);
      setRegistrations(r);
      setStats(s);
      setPendingCouriers(pc);
      setAllCouriers(ac);
      setActiveBusinesses(ab);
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

  async function handleApproveCourier(id: string) {
    try {
      await repo().approveCourier(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível aprovar o motoboy.');
    }
  }

  async function handleRejectCourier(id: string) {
    try {
      await repo().rejectCourier(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível rejeitar o motoboy.');
    }
  }

  async function handleLinkCourier(id: string) {
    const businessId = linkFor[id] ?? '';
    try {
      await repo().linkCourierToBusiness(id, businessId === '' ? null : businessId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível vincular o motoboy.');
    }
  }

  const regByBusiness = new Map(registrations.map((r) => [r.business_id, r]));
  const businessName = (id: string | null) =>
    id ? (activeBusinesses.find((b) => b.id === id)?.nome ?? pending.find((b) => b.id === id)?.nome ?? id) : 'Pool';
  const approvedPoolCouriers = allCouriers.filter((c) => c.status === 'aprovado' && !c.business_id);
  const linkedCouriers = allCouriers.filter((c) => c.business_id);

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

      <h3 className="section-title" style={{ marginTop: 20, marginBottom: 8 }}>
        Motoboys aguardando aprovação ({pendingCouriers.length})
      </h3>
      {loading ? (
        <div className="card">
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      ) : pendingCouriers.length === 0 ? (
        <EmptyState title="Nenhum motoboy pendente." text="Os novos cadastros de entregadores aparecem aqui para aprovar ou rejeitar — ninguém entra entregando sem aprovação." />
      ) : (
        pendingCouriers.map((c) => (
          <article key={c.id} className="card" aria-label={`Cadastro de ${c.nome}`}>
            <strong>{c.nome}</strong>
            <p className="meta" style={{ margin: '4px 0 0' }}>
              {c.veiculo ? COURIER_VEHICLE_LABELS[c.veiculo] : 'Veículo não informado'}
              {c.placa ? ` · placa ${c.placa}` : ''}
              {c.cnh ? ` · CNH ${c.cnh}` : ''}
              {c.telefone ? ` · ${c.telefone}` : ''}
            </p>
            <p className="meta" style={{ margin: '4px 0 0' }}>
              Vínculo pedido: {businessName(c.business_id)}
              {c.pix_chave ? ` · Pix: ${c.pix_chave}` : ' · sem Pix'}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => void handleApproveCourier(c.id)}>
                Aprovar motoboy
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void handleRejectCourier(c.id)}>
                Rejeitar
              </button>
            </div>
          </article>
        ))
      )}

      <h3 className="section-title" style={{ marginTop: 20, marginBottom: 8 }}>
        Motoboys do pool aprovados — vincular a um comércio ({approvedPoolCouriers.length})
      </h3>
      <p className="meta" style={{ margin: '0 0 12px' }}>
        Um motoboy do pool entrega para qualquer comércio. Para ele virar o
        entregador próprio de um comércio, vincule aqui — só o admin muda o
        vínculo (segurança). Para voltar ao pool, escolha “Pool”.
      </p>
      {approvedPoolCouriers.length === 0 && linkedCouriers.length === 0 ? (
        <EmptyState title="Nenhum motoboy aprovado ainda." text="Quando um motoboy for aprovado, ele aparece aqui para vincular a um comércio, se for o caso." />
      ) : (
        <>
          {approvedPoolCouriers.map((c) => (
            <div key={c.id} className="card product-row">
              <div className="product-info">
                <strong>{c.nome}</strong>
                <span className="product-price">
                  {c.veiculo ? COURIER_VEHICLE_LABELS[c.veiculo] : ''}
                  {c.disponivel ? ' · disponível' : ' · indisponível'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <select
                  aria-label={`Vincular ${c.nome} a um comércio`}
                  value={linkFor[c.id] ?? ''}
                  onChange={(e) => setLinkFor((prev) => ({ ...prev, [c.id]: e.target.value }))}
                >
                  <option value="">Pool</option>
                  {activeBusinesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nome}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-primary" onClick={() => void handleLinkCourier(c.id)}>
                  Vincular
                </button>
              </div>
            </div>
          ))}
          {linkedCouriers.map((c) => (
            <div key={c.id} className="card product-row">
              <div className="product-info">
                <strong>{c.nome}</strong>
                <span className="product-price">
                  Entregador próprio — {businessName(c.business_id)}
                  {' · '}
                  {COURIER_STATUS_LABELS[c.status]}
                </span>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => void handleLinkCourier(c.id)}>
                Voltar ao pool
              </button>
            </div>
          ))}
        </>
      )}

      <MfaSection />
    </>
  );
}

/** Verificação em duas etapas (TOTP) do admin — inscrição com QR + código
 *  do app autenticador, lista de fatores e remoção. Sem SMS. Sem bloqueio
 *  de acesso: o admin sem MFA vê o aviso, mas não é trancado para fora
 *  (lockout seria pior que o aviso — a cobrança é processo). */
function MfaSection() {
  const [fatores, setFatores] = useState<TotpFactor[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [inscricao, setInscricao] = useState<MfaEnrollment | null>(null);
  const [codigo, setCodigo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const temVerificado = fatores.some((f) => f.status === 'verified');

  async function carregar() {
    setCarregando(true);
    try {
      setFatores(await listarFatoresMfa());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o MFA.');
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
  }, []);

  async function handleIniciar() {
    setError(null);
    setInfo(null);
    setOcupado(true);
    try {
      setInscricao(await iniciarInscricaoMfa());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível iniciar a verificação em duas etapas.');
    } finally {
      setOcupado(false);
    }
  }

  async function handleVerificar(e: React.FormEvent) {
    e.preventDefault();
    if (!inscricao) return;
    setError(null);
    setOcupado(true);
    try {
      await verificarInscricaoMfa(inscricao.factorId, codigo);
      setInscricao(null);
      setCodigo('');
      setInfo('Verificação em duas etapas ATIVA — o próximo login vai pedir o código do app autenticador.');
      await carregar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível confirmar o código.');
    } finally {
      setOcupado(false);
    }
  }

  async function handleRemover(f: TotpFactor) {
    if (!window.confirm('Remover a verificação em duas etapas desta conta? O login volta a pedir só e-mail e senha.')) return;
    setError(null);
    setOcupado(true);
    try {
      await removerFatorMfa(f.id);
      setInfo('Verificação em duas etapas removida.');
      await carregar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover o fator.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <h3 className="section-title" style={{ marginTop: 20, marginBottom: 8 }}>
        Verificação em duas etapas (admin)
      </h3>
      {error ? <p className="form-error">{error}</p> : null}
      {info ? <p className="form-ok">{info}</p> : null}
      {carregando ? (
        <div className="card">
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      ) : !temVerificado && !inscricao ? (
        <div className="card" style={{ borderColor: '#FFB020' }}>
          <p style={{ margin: 0 }}>
            <strong>Sua conta de admin ainda não tem verificação em duas etapas.</strong>
          </p>
          <p className="meta" style={{ margin: '8px 0 0' }}>
            Ative abaixo com o app autenticador (Google Authenticator, Authy ou
            1Password) — é gratuito e leva 1 minuto. Sem SMS. O login continua
            funcionando sem ela por enquanto, mas o admin é a conta mais
            importante do app.
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} disabled={ocupado} onClick={() => void handleIniciar()}>
            {ocupado ? 'Preparando…' : 'Ativar verificação em duas etapas'}
          </button>
        </div>
      ) : null}

      {inscricao ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h4 className="section-title" style={{ marginBottom: 8 }}>Escaneie o QR no app autenticador</h4>
          <img src={inscricao.qrDataUrl} alt="QR para o app autenticador" width={220} height={220} />
          <p className="meta" style={{ margin: '10px 0 0' }}>
            Sem câmera? Digite o segredo à mão no app autenticador:
          </p>
          <p style={{ margin: '4px 0 0', wordBreak: 'break-all' }}>
            <code>{inscricao.secret}</code>
          </p>
          <form className="form" onSubmit={handleVerificar} noValidate style={{ marginTop: 12 }}>
            <label htmlFor="mfa-codigo">Código de 6 dígitos do app autenticador *</label>
            <input
              id="mfa-codigo"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              inputMode="numeric"
              maxLength={6}
              autoComplete="one-time-code"
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={ocupado}>
                {ocupado ? 'Confirmando…' : 'Confirmar ativação'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setInscricao(null)}>
                Cancelar
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {temVerificado ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>
            <strong>Verificação em duas etapas ativa</strong> — o login pede o código do app autenticador.
          </p>
          {fatores
            .filter((f) => f.status === 'verified')
            .map((f) => (
              <div key={f.id} style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="meta">Fator TOTP ativo desde {new Date(f.created_at).toLocaleDateString('pt-BR')}</span>
                <button type="button" className="btn btn-danger" disabled={ocupado} onClick={() => void handleRemover(f)}>
                  Remover
                </button>
              </div>
            ))}
        </div>
      ) : null}
    </>
  );
}

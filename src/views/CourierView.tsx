// Cadastro de motoboy/entregador — modelo HÍBRIDO (decisão do Manoel, ~14:21).
// O motoboy se cadastra aqui (nome, telefone, veículo/placa, CNH se
// aplicável, Pix para receber). Nasce 'pendente' e precisa de APROVAÇÃO
// do admin — ninguém entra entregando sem aprovação (mesmo padrão do
// comerciante). Vínculo: pool (qualquer comércio da cidade — padrão) ou
// entregador próprio de um comércio SEU (só aparece se você for dono de
// um comércio). Quem tem outro vínculo (funcionário de um comércio) se
// cadastra no pool e o admin vincula ao comércio — o painel do
// comerciante explica o caminho.

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import type { AuthUser } from '../api/auth';
import { courierSchema } from '../api/validation';
import { COURIER_STATUS_LABELS, COURIER_VEHICLE_LABELS, type Business, type Courier, type CourierVehicle } from '../lib/types';
import { IconClock, IconShield } from '../components/icons';
import { AvailabilitySwitch, courierBadge, EmptyState, SectionTitle } from '../components/ui';

export function CourierView({
  user,
  onGoToAccount,
  onOpenCourierPanel,
}: {
  user: AuthUser | null;
  onGoToAccount: () => void;
  onOpenCourierPanel: () => void;
}) {
  const [courier, setCourier] = useState<Courier | null>(null);
  const [myBusinesses, setMyBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [c, bs] = await Promise.all([repo().listMyCourier(), repo().listMyBusinesses()]);
      setCourier(c);
      setMyBusinesses(bs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar.');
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
        <SectionTitle title="Quero entregar (motoboy)" sub="Cadastre-se para fazer entregas na cidade" />
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>
            Para se cadastrar como entregador, entre com a sua conta — o cadastro
            fica vinculado a ela, e é com ela que você aceita as entregas.
          </p>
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
        <SectionTitle title="Quero entregar (motoboy)" sub="Cadastre-se para fazer entregas na cidade" />
        <div className="card" style={{ marginTop: 12 }}>
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      </>
    );
  }

  if (courier) {
    return <CourierStatusCard courier={courier} myBusinesses={myBusinesses} onChanged={refresh} onOpenCourierPanel={onOpenCourierPanel} />;
  }

  return (
    <>
      <SectionTitle title="Quero entregar (motoboy)" sub="Cadastre-se para fazer entregas na cidade" />
      {error ? <p className="form-error" style={{ marginTop: 12 }}>{error}</p> : null}
      <CourierRegistrationForm myBusinesses={myBusinesses} onSubmitted={refresh} />
    </>
  );
}

function CourierRegistrationForm({
  myBusinesses,
  onSubmitted,
}: {
  myBusinesses: Business[];
  onSubmitted: () => void;
}) {
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [veiculo, setVeiculo] = useState<CourierVehicle>('moto');
  const [placa, setPlaca] = useState('');
  const [cnh, setCnh] = useState('');
  const [pixChave, setPixChave] = useState('');
  const [vinculo, setVinculo] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const result = courierSchema.safeParse({
      nome,
      telefone,
      veiculo,
      placa,
      cnh,
      pix_chave: pixChave,
      business_id: vinculo,
    });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Confira os dados.');
      return;
    }
    setSaving(true);
    try {
      await repo().submitCourierRegistration(result.data);
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar o cadastro.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit} noValidate style={{ marginTop: 12 }}>
      {error ? <p className="form-error">{error}</p> : null}
      <label htmlFor="c-nome">Seu nome *</label>
      <input id="c-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: João da Silva" maxLength={80} />
      <label htmlFor="c-tel">Telefone / WhatsApp</label>
      <input id="c-tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="Ex.: (38) 99875-0466" inputMode="tel" maxLength={20} />
      <label htmlFor="c-veiculo">Veículo *</label>
      <select id="c-veiculo" value={veiculo} onChange={(e) => setVeiculo(e.target.value as CourierVehicle)}>
        {(Object.keys(COURIER_VEHICLE_LABELS) as CourierVehicle[]).map((v) => (
          <option key={v} value={v}>
            {COURIER_VEHICLE_LABELS[v]}
          </option>
        ))}
      </select>
      <label htmlFor="c-placa">Placa do veículo</label>
      <input id="c-placa" value={placa} onChange={(e) => setPlaca(e.target.value)} placeholder="Ex.: ABC-1234" maxLength={10} autoCapitalize="characters" />
      <label htmlFor="c-cnh">
        CNH (se aplicável)
        <span className="hint">Para moto e carro — informe o número da CNH, se tiver.</span>
      </label>
      <input id="c-cnh" value={cnh} onChange={(e) => setCnh(e.target.value)} placeholder="Ex.: 01234567890" inputMode="numeric" maxLength={20} />
      <label htmlFor="c-pix">
        Chave Pix (para receber as entregas)
        <span className="hint">CPF, telefone, e-mail ou chave aleatória — é por ela que o comércio te paga.</span>
      </label>
      <input id="c-pix" value={pixChave} onChange={(e) => setPixChave(e.target.value)} placeholder="Ex.: seu CPF ou telefone" autoComplete="off" maxLength={120} />
      <p className="safety-note">
        <IconShield className="icon" aria-hidden="true" />
        <span>
          Não envie dinheiro ou dados bancários para ninguém. Seu Pix é usado
          apenas para receber seus repasses.
        </span>
      </p>
      <label htmlFor="c-vinculo">
        Vínculo
        <span className="hint">
          Pool: você entrega para qualquer comércio da cidade (padrão). Próprio: você é o entregador
          de um comércio seu — só aparece se você for dono de um comércio cadastrado. Se você é
          funcionário de um comércio, cadastre-se no pool: o admin vincula você ao comércio depois.
        </span>
      </label>
      <select id="c-vinculo" value={vinculo} onChange={(e) => setVinculo(e.target.value)}>
        <option value="">Pool — qualquer comércio da cidade</option>
        {myBusinesses.map((b) => (
          <option key={b.id} value={b.id}>
            Entregador próprio — {b.nome}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={saving}>
        {saving ? 'Enviando…' : 'Cadastrar como motoboy'}
      </button>
      <p className="meta" style={{ marginTop: 12 }}>
        Seu cadastro nasce pendente e precisa da aprovação do administrador — por
        segurança, ninguém entra entregando sem aprovação. Você acompanha o
        status aqui mesmo, nesta tela.
      </p>
    </form>
  );
}

function CourierStatusCard({
  courier,
  myBusinesses,
  onChanged,
  onOpenCourierPanel,
}: {
  courier: Courier;
  myBusinesses: Business[];
  onChanged: () => void;
  onOpenCourierPanel: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const vinculo = courier.business_id
    ? myBusinesses.find((b) => b.id === courier.business_id)?.nome ?? 'comércio vinculado'
    : 'Pool — qualquer comércio da cidade';

  async function handleToggleDisponivel() {
    setError(null);
    setSaving(true);
    try {
      await repo().setCourierAvailable(courier.id, !courier.disponivel);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível mudar a disponibilidade.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SectionTitle title="Quero entregar (motoboy)" sub="Seu cadastro de entregador" />
      {error ? <p className="form-error" style={{ marginTop: 12 }}>{error}</p> : null}
      <div className="card courier-card" data-status={courier.status} style={{ marginTop: 12 }}>
        <strong>{courier.nome}</strong>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          {courier.veiculo ? COURIER_VEHICLE_LABELS[courier.veiculo] : 'Veículo não informado'}
          {courier.placa ? ` · placa ${courier.placa}` : ''}
          {courier.telefone ? ` · ${courier.telefone}` : ''}
        </p>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          Vínculo: {vinculo}
          {courier.pix_chave ? ` · Pix: ${courier.pix_chave}` : ' · sem chave Pix'}
        </p>
        <p style={{ margin: '10px 0 0' }}>
          Status:{' '}
          <span className={`badge ${courierBadge(courier.status)}`}>
            {COURIER_STATUS_LABELS[courier.status]}
          </span>
        </p>
        {courier.status === 'pendente' ? (
          <p className="meta" style={{ margin: '10px 0 0' }}>
            Seu cadastro está aguardando a aprovação do administrador. Quando for
            aprovado, você passa a receber as entregas do pool (e do seu comércio,
            se for o caso) — e este painel libera o botão de disponibilidade.
          </p>
        ) : null}
        {courier.status === 'rejeitado' ? (
          <p className="meta" style={{ margin: '10px 0 0' }}>
            Seu cadastro foi rejeitado pelo administrador. Confira seus dados com
            ele e faça um novo cadastro, se for o caso.
          </p>
        ) : null}
        {courier.status === 'aprovado' ? (
          <>
            <div style={{ marginTop: 12 }}>
              <AvailabilitySwitch
                disponivel={courier.disponivel}
                disabled={saving}
                onToggle={() => void handleToggleDisponivel()}
              />
            </div>
            <p className="meta" style={{ margin: '8px 0 0' }}>
              Quando você está disponível, as entregas do pool chegam para você
              (notificação + som). Desligue quando não puder entregar.
            </p>
            <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onOpenCourierPanel}>
              Abrir painel do motoboy
            </button>
          </>
        ) : null}
      </div>
      {courier.status !== 'aprovado' ? (
        <div style={{ marginTop: 12 }}>
          <EmptyState
            icon={<IconClock className="icon" />}
            title="Cadastro enviado."
            text="Aguarde a aprovação do administrador."
          />
        </div>
      ) : null}
    </>
  );
}

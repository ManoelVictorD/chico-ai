// Conta — entrar / criar conta / sair / editar perfil.
// A conta é OBRIGATÓRIA para pedir, favoritar e gerenciar um comércio
// (como no iFood: navegar no diretório é livre, mas pedir e vender
// exigem conta). Cadastro estilo iFood: nome, e-mail, telefone e
// endereço de entrega; senha forte (mín. 12 caracteres, letra + número).
// Recuperação de senha por e-mail (link do Supabase).

import { useEffect, useState } from 'react';
import { getCurrentUser, resetPassword, signIn, signInWithEmailLink, signInWithGoogle, signUp, signOut, updateProfile, changePassword, type AuthUser } from '../api/auth';
import { ativarPush, desativarPush, assinaturaPushAtiva, pushSuportado, permissaoPush } from '../lib/push';
import { profileSchema } from '../api/validation';
import { SectionTitle } from '../components/ui';
import { IconGoogle } from '../components/icons';
import { somAtivo, definirSomAtivo } from '../utils/som-notificacao';
import { formatLastSeen, listSessions, revokeOtherSessions, type ActiveSession } from '../lib/session';

export function AuthView({
  user,
  onUserChange,
}: {
  user: AuthUser | null;
  onUserChange: (user: AuthUser | null) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [endereco, setEndereco] = useState('');
  const [enderecoComplemento, setEnderecoComplemento] = useState('');
  const [enderecoReferencia, setEnderecoReferencia] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === 'reset') {
        await resetPassword(email);
        setInfo('Enviamos um link de redefinição para o seu e-mail. Olhe também o spam.');
        return;
      }
      if (mode === 'signup') {
        if (!nome.trim()) {
          setError('Informe seu nome.');
          return;
        }
        const u = await signUp({
          email,
          password,
          nome: nome.trim(),
          telefone: telefone.trim() || null,
          endereco: endereco.trim() || null,
          endereco_complemento: enderecoComplemento.trim() || null,
          endereco_referencia: enderecoReferencia.trim() || null,
        });
        onUserChange(u);
        setInfo('Conta criada! Confirme seu e-mail (olhe a caixa de entrada) para entrar.');
        return;
      }
      const u = await signIn(email, password);
      onUserChange(u);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    await signOut();
    onUserChange(null);
  }

  async function handleGoogle() {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      // Redireciona para o Google (OAuth) — não há retorno nesta função.
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível entrar com o Google.');
      setBusy(false);
    }
  }

  async function handleEmailLink() {
    setError(null);
    setInfo(null);
    if (!email.trim()) {
      setError('Informe seu e-mail para receber o link de entrada.');
      return;
    }
    setBusy(true);
    try {
      await signInWithEmailLink(email);
      setInfo('Enviamos um link de entrada para o seu e-mail. Abra o link para entrar (olhe também o spam).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar o link.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRefresh() {
    const u = await getCurrentUser();
    onUserChange(u);
  }

  if (user) {
    return (
      <ProfileEditor
        user={user}
        onSaved={onUserChange}
        onSignOut={() => void handleSignOut()}
        onRefresh={() => void handleRefresh()}
      />
    );
  }

  return (
    <>
      <SectionTitle
        title={mode === 'signup' ? 'Criar conta' : mode === 'reset' ? 'Recuperar senha' : 'Entrar'}
        sub={
          mode === 'signup'
            ? 'Para pedir, favoritar e cadastrar seu comércio. É grátis — e seu endereço já fica salvo para a entrega.'
            : 'Entre para pedir, favoritar e gerenciar seu comércio.'
        }
      />
      <form className="form" onSubmit={handleSubmit} noValidate style={{ marginTop: 12 }}>
        {error ? <p className="form-error">{error}</p> : null}
        {info ? <p className="form-ok">{info}</p> : null}

        {/* Login facilitado: Google (um toque, sem senha) ou link por e-mail.
            O e-mail/senha continua abaixo como alternativa. */}
        {mode !== 'reset' ? (
          <>
            <button type="button" className="btn btn-outline" onClick={() => void handleGoogle()} disabled={busy} style={{ marginTop: 4 }}>
              <IconGoogle className="icon" aria-hidden="true" /> Continuar com Google
            </button>
            <div className="divider" aria-hidden="true">
              <span>ou</span>
            </div>
          </>
        ) : null}

        {mode === 'signup' ? (
          <>
            <label htmlFor="a-nome">Seu nome *</label>
            <input id="a-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Maria" autoComplete="name" maxLength={80} />
            <label htmlFor="a-telefone">
              Telefone (WhatsApp)
              <span className="hint">Para o comércio confirmar seu pedido.</span>
            </label>
            <input id="a-telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(38) 99875-0466" autoComplete="tel" inputMode="tel" maxLength={20} />
            <label htmlFor="a-endereco">
              Endereço de entrega
              <span className="hint">Rua e número — já fica salvo para seus pedidos.</span>
            </label>
            <input id="a-endereco" value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="Ex.: Rua São José, 123" autoComplete="street-address" maxLength={120} />
            <label htmlFor="a-complemento">Complemento</label>
            <input id="a-complemento" value={enderecoComplemento} onChange={(e) => setEnderecoComplemento(e.target.value)} placeholder="Apto, casa, bloco…" maxLength={60} />
            <label htmlFor="a-referencia">Ponto de referência</label>
            <input id="a-referencia" value={enderecoReferencia} onChange={(e) => setEnderecoReferencia(e.target.value)} placeholder="Ex.: Perto da praça" maxLength={120} />
          </>
        ) : null}

        <label htmlFor="a-email">E-mail *</label>
        <input
          id="a-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="voce@email.com"
          autoComplete="email"
          inputMode="email"
        />

        {mode !== 'reset' ? (
          <>
            <label htmlFor="a-senha">
              Senha *
              <span className="hint">Mínimo 12 caracteres, com letra e número.</span>
            </label>
            <input
              id="a-senha"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Sua senha"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
          </>
        ) : null}

        <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={busy}>
          {busy
            ? 'Aguarde…'
            : mode === 'signup'
              ? 'Criar minha conta'
              : mode === 'reset'
                ? 'Enviar link de redefinição'
                : 'Entrar'}
        </button>
      </form>

      <div className="btn-row" style={{ marginTop: 12 }}>
        {mode === 'login' ? (
          <>
            <button type="button" className="btn btn-outline" onClick={() => { setMode('signup'); setError(null); setInfo(null); }}>
              Não tenho conta — criar uma
            </button>
            <button type="button" className="btn btn-text" onClick={() => void handleEmailLink()} disabled={busy}>
              Entrar com link por e-mail (sem senha)
            </button>
            <button type="button" className="btn btn-text" onClick={() => { setMode('reset'); setError(null); setInfo(null); }}>
              Esqueci minha senha
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-outline" onClick={() => { setMode('login'); setError(null); setInfo(null); }}>
            Já tenho conta — entrar
          </button>
        )}
      </div>

      <p className="meta" style={{ marginTop: 12 }}>
        Sem conta você pode navegar pelo diretório e ver ofertas. Para pedir,
        favoritar e cadastrar seu comércio, crie sua conta — é grátis.
      </p>
    </>
  );
}

/** Edição do perfil do usuário logado (nome, telefone, endereço). */
function ProfileEditor({
  user,
  onSaved,
  onSignOut,
  onRefresh,
}: {
  user: AuthUser;
  onSaved: (user: AuthUser) => void;
  onSignOut: () => void;
  onRefresh: () => void;
}) {
  const [nome, setNome] = useState(user.nome ?? '');
  const [telefone, setTelefone] = useState(user.telefone ?? '');
  const [endereco, setEndereco] = useState(user.endereco ?? '');
  const [enderecoComplemento, setEnderecoComplemento] = useState(user.endereco_complemento ?? '');
  const [enderecoReferencia, setEnderecoReferencia] = useState(user.endereco_referencia ?? '');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmaSenha, setConfirmaSenha] = useState('');
  const [senhaMsg, setSenhaMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [trocandoSenha, setTrocandoSenha] = useState(false);
  const [pushAtivo, setPushAtivo] = useState<boolean | null>(null);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [pushOcupado, setPushOcupado] = useState(false);
  // Sessões ativas (controle de sessão gratuito — alternativa ao Pro).
  // null = ainda carregando ou sem sessões registradas (a seção some).
  const [sessoes, setSessoes] = useState<ActiveSession[] | null>(null);
  const [sessaoMsg, setSessaoMsg] = useState<string | null>(null);
  const [encerrandoSessoes, setEncerrandoSessoes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Som de notificações (padrão: ligado). A preferência fica no aparelho.
  const [som, setSom] = useState<boolean>(() => somAtivo());

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const parsed = profileSchema.safeParse({ nome, telefone, endereco, endereco_complemento: enderecoComplemento, endereco_referencia: enderecoReferencia });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Confira os dados do perfil.');
      return;
    }
    setBusy(true);
    try {
      const u = await updateProfile(parsed.data);
      onSaved(u);
      setInfo('Perfil atualizado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setSenhaMsg(null);
    if (novaSenha !== confirmaSenha) {
      setSenhaMsg({ ok: false, texto: 'A confirmação não bate com a nova senha.' });
      return;
    }
    setTrocandoSenha(true);
    try {
      await changePassword(novaSenha);
      setNovaSenha('');
      setConfirmaSenha('');
      setSenhaMsg({ ok: true, texto: 'Senha trocada.' });
    } catch (err) {
      setSenhaMsg({ ok: false, texto: err instanceof Error ? err.message : 'Não foi possível trocar a senha.' });
    } finally {
      setTrocandoSenha(false);
    }
  }

  useEffect(() => {
    let vivo = true;
    void assinaturaPushAtiva()
      .then((ativa) => {
        if (vivo) setPushAtivo(ativa);
      })
      .catch(() => {
        if (vivo) setPushAtivo(false);
      });
    return () => {
      vivo = false;
    };
  }, []);

  // Sessões ativas deste usuário (fail open: sem sessões ou sem tabela,
  // a seção simplesmente não aparece — nada aqui quebra a conta).
  useEffect(() => {
    let vivo = true;
    void listSessions(user.id).then((lista) => {
      if (vivo) setSessoes(lista);
    });
    return () => {
      vivo = false;
    };
  }, [user.id]);

  async function handleEncerrarOutrasSessoes() {
    setSessaoMsg(null);
    setEncerrandoSessoes(true);
    try {
      await revokeOtherSessions(user.id);
      setSessoes(await listSessions(user.id));
      setSessaoMsg('Outras sessões encerradas. Os outros aparelhos saem quando voltarem ao app.');
    } catch (err) {
      setSessaoMsg(err instanceof Error ? err.message : 'Não foi possível encerrar as outras sessões.');
    } finally {
      setEncerrandoSessoes(false);
    }
  }

  async function handleAtivarPush() {
    setPushMsg(null);
    setPushOcupado(true);
    try {
      await ativarPush();
      setPushAtivo(true);
      setPushMsg('Notificações ativas neste aparelho — você recebe os avisos de pedidos e mensagens mesmo com o app fechado.');
    } catch (err) {
      setPushMsg(err instanceof Error ? err.message : 'Não foi possível ativar as notificações.');
    } finally {
      setPushOcupado(false);
    }
  }

  async function handleDesativarPush() {
    setPushMsg(null);
    setPushOcupado(true);
    try {
      await desativarPush();
      setPushAtivo(false);
      setPushMsg('Notificações desativadas neste aparelho.');
    } catch (err) {
      setPushMsg(err instanceof Error ? err.message : 'Não foi possível desativar as notificações.');
    } finally {
      setPushOcupado(false);
    }
  }

  // Iniciais para o avatar (§9.10): círculo 64 px azul claro, iniciais
  // em azul escuro, Headline M.
  const iniciais =
    (user.nome ?? user.email ?? '?')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('') || '?';

  return (
    <>
      <SectionTitle title="Minha conta" sub="Você está conectado" />
      <div className="card card-accent-blue" style={{ marginTop: 12 }}>
        <div className="profile-head">
          <span className="avatar" aria-hidden="true">{iniciais}</span>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>{user.nome ?? user.email ?? 'Sem nome'}</strong>
            <p className="meta" style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{user.email ?? 'Sem e-mail'}</p>
            <span className={`badge ${user.role === 'admin' ? 'badge-promo' : user.role === 'comerciante' ? 'badge-success' : 'badge-info'}`} style={{ marginTop: 6 }}>
              {user.role === 'admin' ? 'Administrador' : user.role === 'comerciante' ? 'Comerciante' : 'Morador'}
            </span>
          </div>
        </div>
        <div className="btn-row" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-outline" onClick={onRefresh}>
            Atualizar dados
          </button>
          <button type="button" className="btn btn-text" onClick={onSignOut}>
            Sair da conta
          </button>
        </div>
        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={som}
            onChange={(e) => {
              setSom(e.target.checked);
              definirSomAtivo(e.target.checked);
            }}
          />
          <span>Som de notificações (novo pedido, status, mensagem)</span>
        </label>
      </div>

      <form className="form" onSubmit={handleSave} noValidate style={{ marginTop: 16 }}>
        <SectionTitle title="Seus dados" sub="Nome, telefone e endereço de entrega — usados nos seus pedidos." />
        {error ? <p className="form-error">{error}</p> : null}
        {info ? <p className="form-ok">{info}</p> : null}
        <label htmlFor="p-nome">Seu nome *</label>
        <input id="p-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Maria" autoComplete="name" maxLength={80} />
        <label htmlFor="p-telefone">Telefone (WhatsApp)</label>
        <input id="p-telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(38) 99875-0466" autoComplete="tel" inputMode="tel" maxLength={20} />
        <label htmlFor="p-endereco">Endereço de entrega</label>
        <input id="p-endereco" value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="Ex.: Rua São José, 123" autoComplete="street-address" maxLength={120} />
        <label htmlFor="p-complemento">Complemento</label>
        <input id="p-complemento" value={enderecoComplemento} onChange={(e) => setEnderecoComplemento(e.target.value)} placeholder="Apto, casa, bloco…" maxLength={60} />
        <label htmlFor="p-referencia">Ponto de referência</label>
        <input id="p-referencia" value={enderecoReferencia} onChange={(e) => setEnderecoReferencia(e.target.value)} placeholder="Ex.: Perto da praça" maxLength={120} />
        <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar meus dados'}
        </button>
      </form>

      <form className="form" onSubmit={handleChangePassword} noValidate style={{ marginTop: 16 }}>
        <SectionTitle title="Trocar senha" sub="Mínimo 12 caracteres, com letra e número." />
        {senhaMsg ? <p className={senhaMsg.ok ? 'form-ok' : 'form-error'}>{senhaMsg.texto}</p> : null}
        <label htmlFor="p-nova-senha">Nova senha *</label>
        <input id="p-nova-senha" type="password" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} placeholder="Nova senha" autoComplete="new-password" />
        <label htmlFor="p-confirma-senha">Confirmar a nova senha *</label>
        <input id="p-confirma-senha" type="password" value={confirmaSenha} onChange={(e) => setConfirmaSenha(e.target.value)} placeholder="Repita a nova senha" autoComplete="new-password" />
        <button type="submit" className="btn btn-outline" style={{ marginTop: 20 }} disabled={trocandoSenha}>
          {trocandoSenha ? 'Trocando…' : 'Trocar minha senha'}
        </button>
      </form>

      {/* Notificações push (Web Push gratuito — Android/desktop; no iPhone só
          funciona com o app instalado na tela inicial, iOS 16.4+). */}
      <div className="card" style={{ marginTop: 16 }}>
        <SectionTitle title="Notificações" sub="Avisos de pedidos, mensagens e entregas neste aparelho" />
        {pushMsg ? <p className="meta" style={{ marginTop: 8 }}>{pushMsg}</p> : null}
        {!pushSuportado() ? (
          <p className="meta" style={{ marginTop: 8 }}>
            Este navegador/aparelho não aceita notificações push do Chico Aí.
            No iPhone, instale o app na tela inicial (iOS 16.4 ou mais novo) e
            ative aqui depois.
          </p>
        ) : pushAtivo ? (
          <>
            <p className="meta" style={{ marginTop: 8 }}>
              Notificações ativas neste aparelho.
              {permissaoPush() === 'granted' ? '' : ' (permissão do navegador: ' + permissaoPush() + ')'}
            </p>
            <button type="button" className="btn btn-outline" style={{ marginTop: 8 }} disabled={pushOcupado} onClick={() => void handleDesativarPush()}>
              {pushOcupado ? 'Desativando…' : 'Desativar notificações neste aparelho'}
            </button>
          </>
        ) : (
          <>
            <p className="meta" style={{ marginTop: 8 }}>
              Ative para receber os avisos de pedidos, mensagens do comércio e
              entregas mesmo com o app fechado.
            </p>
            <button type="button" className="btn btn-secondary" style={{ marginTop: 8 }} disabled={pushOcupado} onClick={() => void handleAtivarPush()}>
              {pushOcupado ? 'Ativando…' : 'Ativar notificações'}
            </button>
          </>
        )}
      </div>

      {/* Sessões ativas (controle de sessão gratuito — alternativa ao Pro):
          só aparece quando há sessões registradas (tabela user_sessions). */}
      {sessoes !== null && sessoes.length > 0 ? (
        <div className="card" style={{ marginTop: 16 }}>
          <SectionTitle title="Sessões ativas" sub="Aparelhos conectados nesta conta — encerre os que você não reconhece." />
          {sessaoMsg ? <p className="meta" style={{ marginTop: 8 }}>{sessaoMsg}</p> : null}
          <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            {sessoes.map((s) => (
              <li key={s.sessionKey} style={{ marginTop: 6 }}>
                {s.deviceLabel ?? 'Aparelho'} — visto {formatLastSeen(s.lastSeenAt)}
                {s.isCurrent ? ' (este aparelho)' : ''}
              </li>
            ))}
          </ul>
          {sessoes.some((s) => !s.isCurrent) ? (
            <button type="button" className="btn btn-outline" style={{ marginTop: 12 }} disabled={encerrandoSessoes} onClick={() => void handleEncerrarOutrasSessoes()}>
              {encerrandoSessoes ? 'Encerrando…' : 'Encerrar outras sessões'}
            </button>
          ) : (
            <p className="meta" style={{ marginTop: 8 }}>Só este aparelho está conectado.</p>
          )}
        </div>
      ) : null}

      <p className="meta" style={{ marginTop: 12 }}>
        Seus dados: só nome, telefone e endereço, para a conta e a entrega. Nada é
        vendido ou compartilhado. Você pode pedir a exclusão da conta a qualquer
        momento falando com o admin.
      </p>
    </>
  );
}

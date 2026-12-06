// Conta — entrar / criar conta / sair (só existe no modo Supabase).
// A conta NÃO é obrigatória para usar o app: morador usa tudo sem conta.
// Ela serve para o comerciante gerenciar o negócio e para favoritos em
// mais de um aparelho. Senha forte (mín. 8 caracteres, letra + número).

import { useState } from 'react';
import { getCurrentUser, resetPassword, signIn, signUp, signOut, type AuthUser } from '../api/auth';
import { SectionTitle } from '../components/ui';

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
        const u = await signUp(email, password, nome.trim());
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

  async function handleRefresh() {
    const u = await getCurrentUser();
    onUserChange(u);
  }

  if (user) {
    return (
      <>
        <SectionTitle title="Minha conta" sub="Você está conectado" />
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>
            <strong>{user.email ?? 'Sem e-mail'}</strong>
            <br />
            <span className="meta">
              Papel: {user.role === 'admin' ? 'Administrador' : user.role === 'comerciante' ? 'Comerciante' : 'Morador'}
            </span>
          </p>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-outline" onClick={() => void handleRefresh()}>
              Atualizar dados
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void handleSignOut()}>
              Sair da conta
            </button>
          </div>
        </div>
        <p className="meta" style={{ marginTop: 12 }}>
          Seus dados: só e-mail e nome, para a conta. Nada é vendido ou compartilhado.
          Você pode pedir a exclusão da conta a qualquer momento falando com o admin.
        </p>
      </>
    );
  }

  return (
    <>
      <SectionTitle
        title={mode === 'signup' ? 'Criar conta' : mode === 'reset' ? 'Recuperar senha' : 'Entrar'}
        sub="A conta é opcional — o app funciona sem ela. Ela serve para o comerciante e para favoritos em mais de um aparelho."
      />
      <form className="form" onSubmit={handleSubmit} noValidate style={{ marginTop: 12 }}>
        {error ? <p className="form-error">{error}</p> : null}
        {info ? <p className="form-ok">{info}</p> : null}

        {mode === 'signup' ? (
          <>
            <label htmlFor="a-nome">Seu nome *</label>
            <input id="a-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Maria" autoComplete="name" maxLength={80} />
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
              <span className="hint">Mínimo 8 caracteres, com letra e número.</span>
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
            <button type="button" className="btn btn-ghost" onClick={() => { setMode('reset'); setError(null); setInfo(null); }}>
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
        Sem conta você continua usando tudo: diretório, ofertas, pedidos por WhatsApp
        e favoritos neste aparelho.
      </p>
    </>
  );
}

// Ajuda e suporte — artigos da central de ajuda (help_articles) + abertura
// de ticket (support_tickets). O atendimento é HUMANO em v1: o campo
// atendido_por já existe para o time de agentes de IA (futuro) e fica como
// está — aqui o ticket nasce com canal escolhido pelo usuário e resposta
// humana do admin/comércio.

import { useEffect, useState } from 'react';
import type { AuthUser } from '../api/auth';
import { repo } from '../api/directory';
import type { HelpArticle, SupportTicket } from '../lib/types';
import { IconChat, IconChevron } from '../components/icons';
import { EmptyState, SectionTitle, ticketBadge } from '../components/ui';

const CANAL_LABELS: Record<SupportTicket['canal'], string> = {
  app: 'No app (resposta aqui)',
  whatsapp: 'No WhatsApp',
  email: 'Por e-mail',
};

const TICKET_STATUS_LABELS: Record<SupportTicket['status'], string> = {
  aberto: 'Aberto — aguardando resposta',
  em_atendimento: 'Em atendimento',
  resolvido: 'Resolvido',
  fechado: 'Fechado',
};

export function HelpView({ user, onGoToAccount }: { user: AuthUser | null; onGoToAccount: () => void }) {
  const [articles, setArticles] = useState<HelpArticle[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  /* Erro de CARREGAMENTO (artigos/tickets) — nunca exibe texto técnico
   * cru (§8.15: falha de carregamento = empty state amigável + botão
   * "Tentar novamente"). Erro de FORMULÁRIO usa `error` separado. */
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [assunto, setAssunto] = useState('');
  const [canal, setCanal] = useState<SupportTicket['canal']>('app');
  const [mensagem, setMensagem] = useState('');
  const [sending, setSending] = useState(false);

  async function carregar() {
    setLoading(true);
    setLoadError(false);
    try {
      const arts = await repo().listHelpArticles();
      setArticles(arts);
      if (user) setTickets(await repo().listMySupportTickets());
    } catch {
      // Mensagem amigável e genérica — o erro técnico (ex.: coluna do
      // banco) nunca chega à tela do usuário (§8.15).
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  async function handleTicket(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (assunto.trim().length < 2) {
      setError('Informe o assunto do ticket.');
      return;
    }
    if (mensagem.trim().length < 10) {
      setError('Descreva o problema com no mínimo 10 caracteres.');
      return;
    }
    setSending(true);
    try {
      await repo().createSupportTicket(assunto.trim(), mensagem.trim(), canal);
      setAssunto('');
      setMensagem('');
      setInfo('Ticket aberto — o atendimento é humano e responde pelo canal que você escolheu.');
      await carregar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível abrir o ticket.');
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <SectionTitle title="Ajuda e suporte" sub="Perguntas frequentes e atendimento humano" />
      {error ? <p className="form-error" style={{ marginTop: 12 }}>{error}</p> : null}
      {info ? <p className="form-ok" style={{ marginTop: 12 }}>{info}</p> : null}

      <h3 className="subsection-title" style={{ marginTop: 16, marginBottom: 8 }}>Perguntas frequentes</h3>
      {loadError ? (
        <div>
          <EmptyState
            icon={<IconChat className="icon" />}
            title="Não foi possível carregar a ajuda. Tente novamente."
            text="As perguntas frequentes não carregaram desta vez — pode ser a conexão."
          />
          <button type="button" className="btn btn-tonal btn-block" style={{ marginTop: 12 }} onClick={() => void carregar()}>
            Tentar novamente
          </button>
        </div>
      ) : loading ? (
        <div className="card">
          <p className="meta" style={{ margin: 0 }}>Carregando…</p>
        </div>
      ) : articles.length === 0 ? (
        <EmptyState
          icon={<IconChat className="icon" />}
          title="Nenhum artigo ainda."
          text="Os artigos de ajuda aparecem aqui — enquanto isso, abra um ticket abaixo."
        />
      ) : (
        articles.map((a) => (
          <details key={a.id} className="card faq" style={{ marginTop: 8 }}>
            <summary>
              <span>{a.titulo}</span>
              <IconChevron className="icon faq-arrow" aria-hidden="true" />
            </summary>
            <p className="faq-answer">{a.conteudo}</p>
          </details>
        ))
      )}

      <h3 className="subsection-title" style={{ marginTop: 20, marginBottom: 8 }}>Abrir um ticket</h3>
      {!user ? (
        <div className="card">
          <p style={{ margin: 0 }}>
            Para abrir um ticket, entre com sua conta — é ela que identifica você para o atendimento.
          </p>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToAccount}>
            Entrar com minha conta
          </button>
        </div>
      ) : (
        <form className="form" onSubmit={handleTicket} noValidate style={{ marginTop: 12 }}>
          <label htmlFor="tk-assunto">Assunto *</label>
          <input id="tk-assunto" value={assunto} onChange={(e) => setAssunto(e.target.value)} placeholder="Ex.: meu pedido não chegou" maxLength={120} />
          <label htmlFor="tk-canal">Como quer a resposta? *</label>
          <select id="tk-canal" value={canal} onChange={(e) => setCanal(e.target.value as SupportTicket['canal'])}>
            {(Object.keys(CANAL_LABELS) as SupportTicket['canal'][]).map((c) => (
              <option key={c} value={c}>
                {CANAL_LABELS[c]}
              </option>
            ))}
          </select>
          <label htmlFor="tk-msg">Descreva o problema *</label>
          <textarea
            id="tk-msg"
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
            placeholder="Conte o que aconteceu, com o número do pedido se tiver"
            maxLength={1000}
            rows={4}
          />
          <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }} disabled={sending}>
            {sending ? 'Enviando…' : 'Abrir ticket'}
          </button>
          <p className="meta" style={{ marginTop: 10 }}>
            O atendimento é feito por uma pessoa — não por robô. O campo de
            atendimento por agente de IA existe no sistema para o futuro e não
            muda nada aqui.
          </p>
        </form>
      )}

      {user ? (
        <>
          <h3 className="subsection-title" style={{ marginTop: 20, marginBottom: 8 }}>Meus tickets ({tickets.length})</h3>
          {loadError ? (
            <div>
              <EmptyState
                icon={<IconChat className="icon" />}
                title="Não foi possível carregar seus tickets. Tente novamente."
                text="A lista não carregou desta vez — pode ser a conexão. Seus tickets continuam salvos."
              />
              <button type="button" className="btn btn-tonal btn-block" style={{ marginTop: 12 }} onClick={() => void carregar()}>
                Tentar novamente
              </button>
            </div>
          ) : tickets.length === 0 ? (
            <EmptyState
              icon={<IconChat className="icon" />}
              title="Nenhum ticket ainda."
              text="Quando você abrir um ticket, ele aparece aqui com a resposta."
            />
          ) : (
            tickets.map((t) => (
              <article key={t.id} className="card" style={{ marginTop: 8 }} aria-label={`Ticket ${t.assunto}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong>{t.assunto}</strong>
                  <span className={`badge ${ticketBadge(t.status)}`}>{TICKET_STATUS_LABELS[t.status]}</span>
                </div>
                <p className="meta" style={{ margin: '6px 0 0' }}>
                  {new Date(t.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  {' · '}
                  {CANAL_LABELS[t.canal]}
                </p>
                <p style={{ margin: '8px 0 0' }}>{t.mensagem}</p>
                {t.resposta ? (
                  <p style={{ margin: '8px 0 0' }}>
                    <strong>Resposta:</strong> {t.resposta}
                  </p>
                ) : null}
              </article>
            ))
          )}
        </>
      ) : null}
    </>
  );
}

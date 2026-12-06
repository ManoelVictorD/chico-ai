import type { ReactNode } from 'react';
import { formatHours, openStatus } from '../lib/hours';
import { formatPhone, mapsLink, telLink, waLink } from '../lib/contacts';
import { categoryById, type Business } from '../lib/types';
import { IconChat, IconClock, IconHeart, IconPhone, IconPin, IconShare } from './icons';

export function SectionTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <h2 className="section-title">{title}</h2>
      {sub ? <p className="section-sub">{sub}</p> : null}
    </div>
  );
}

export function EmptyState({ title, text }: { title: string; text?: string }) {
  return (
    <div className="empty card">
      <strong>{title}</strong>
      {text ? <p>{text}</p> : null}
    </div>
  );
}

export function OpenBadge({ business }: { business: Business }) {
  const st = openStatus(business.horario);
  return (
    <span className={`badge ${st.aberto ? 'badge-open' : 'badge-closed'}`}>
      <span className="dot" aria-hidden="true" />
      {st.rotulo}
    </span>
  );
}

export function BusinessCard({
  business,
  onOpen,
  favorite,
  onToggleFavorite,
}: {
  business: Business;
  onOpen: () => void;
  favorite?: boolean;
  onToggleFavorite?: (id: string) => void;
}) {
  const category = categoryById(business.categoria_id);
  const wa = waLink(business.whatsapp, business.nome);
  return (
    <article className="biz-card" aria-label={business.nome}>
      <button
        type="button"
        onClick={onOpen}
        style={{
          all: 'unset',
          display: 'block',
          width: '100%',
          cursor: 'pointer',
        }}
      >
        <h3>{business.nome}</h3>
        <p className="meta">
          {category?.nome ?? business.categoria_id}
          {business.bairro ? ` · ${business.bairro}` : ''}
          {business.endereco ? ` · ${business.endereco}` : ''}
        </p>
        <span className="row">
          <OpenBadge business={business} />
          {business.verificado ? <span className="badge badge-verified">Verificado</span> : null}
        </span>
      </button>
      <span className="row">
        {wa ? (
          <a
            className="btn btn-whatsapp"
            style={{ flex: 1, minHeight: 52 }}
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.stopPropagation();
            }}
          >
            <IconChat className="icon" /> Chamar no WhatsApp
          </a>
        ) : business.telefone ? (
          <a className="btn btn-primary" style={{ flex: 1, minHeight: 52 }} href={telLink(business.telefone) ?? '#'}>
            <IconPhone className="icon" /> Ligar {formatPhone(business.telefone)}
          </a>
        ) : (
          <span className="meta">Contato a confirmar em campo.</span>
        )}
        {onToggleFavorite ? (
          <button
            type="button"
            className="btn btn-ghost"
            aria-label={favorite ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
            aria-pressed={favorite ?? false}
            onClick={() => onToggleFavorite(business.id)}
            style={{ minWidth: 56 }}
          >
            <IconHeart className="icon" />
            {favorite ? 'Salvo' : 'Salvar'}
          </button>
        ) : null}
      </span>
    </article>
  );
}

export function ContactButtons({
  business,
  onWhatsappClick,
  onShare,
}: {
  business: Business;
  onWhatsappClick?: () => void;
  onShare?: () => void;
}) {
  const wa = waLink(business.whatsapp, business.nome);
  const tel = telLink(business.telefone);
  return (
    <div className="btn-row">
      {wa ? (
        <a
          className="btn btn-whatsapp"
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onWhatsappClick}
        >
          <IconChat className="icon" /> Chamar no WhatsApp
        </a>
      ) : null}
      {tel ? (
        <a className="btn btn-primary" href={tel}>
          <IconPhone className="icon" /> Ligar {formatPhone(business.telefone)}
        </a>
      ) : null}
      <div style={{ display: 'flex', gap: 10 }}>
        <a className="btn btn-outline" style={{ flex: 1 }} href={mapsLink(business)} target="_blank" rel="noopener noreferrer">
          <IconPin className="icon" /> Ver no mapa
        </a>
        {onShare ? (
          <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={onShare}>
            <IconShare className="icon" /> Compartilhar
          </button>
        ) : null}
      </div>
      {!wa && !tel ? (
        <p className="meta" style={{ margin: 0 }}>
          Este comércio ainda não tem telefone confirmado. Ajude a completar: fale com o admin.
        </p>
      ) : null}
    </div>
  );
}

export function HoursBlock({ business }: { business: Business }) {
  const st = openStatus(business.horario);
  return (
    <dl style={{ margin: 0 }}>
      <div className="kv">
        <dt>
          <IconClock className="icon" /> Horário
        </dt>
        <dd>
          {business.horario ? (
            <>
              <strong>{st.rotulo}</strong>
              <br />
              <span style={{ whiteSpace: 'pre-line' }}>
                {formatHoursText(business)}
              </span>
            </>
          ) : (
            'Horário não informado'
          )}
          {business.horario_original ? (
            <>
              <br />
              <span style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>
                Fonte: {business.horario_original}
              </span>
            </>
          ) : null}
        </dd>
      </div>
    </dl>
  );
}

function formatHoursText(business: Business): string {
  return formatHours(business.horario).replace(/ · /g, '\n');
}

export type { ReactNode };

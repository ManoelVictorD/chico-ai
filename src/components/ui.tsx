import type { ReactNode } from 'react';
import { formatHours, openStatus } from '../lib/hours';
import { formatPhone, mapsLink, telLink, waLink } from '../lib/contacts';
import { categoryById, type Business, type ComplaintStatus, type CourierStatus, type DeliveryStatus, type OrderStatus, type SupportTicket } from '../lib/types';
import { CategoryIcon, IconChat, IconClock, IconHeart, IconPhone, IconPin, IconShare } from './icons';

export function SectionTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <h2 className="section-title">{title}</h2>
      {sub ? <p className="section-sub">{sub}</p> : null}
    </div>
  );
}

/* Selos por significado (§8.9 do design system — um só lugar decide a
 * cor, nenhuma tela inventa selo próprio):
 * badge-success = verde sólido (ok/concluído/aberto);
 * badge-attention = dourado claro (atenção/em andamento/disputa);
 * badge-info = céu claro (informação/em trânsito);
 * badge-error = erro claro (cancelado/problema);
 * badge-closed = cinza (fechado/inativo);
 * badge-promo = dourado sólido, texto escuro (promoção);
 * badge-coupon = verde claro (cupom); badge-new = azul claro (novo). */
export function orderBadge(status: OrderStatus): string {
  switch (status) {
    case 'entregue':
      return 'badge-success';
    case 'reembolsado':
      return 'badge-info';
    case 'confirmado':
    case 'preparando':
    case 'em_disputa':
      return 'badge-attention';
    case 'problema_na_entrega':
    case 'cancelado':
      return 'badge-error';
    case 'enviado':
    case 'a_caminho':
      return 'badge-info';
    default:
      return 'badge-info';
  }
}

export function complaintBadge(status: ComplaintStatus): string {
  switch (status) {
    case 'resolvida':
      return 'badge-success';
    case 'aberta':
    case 'em_analise':
    case 'aguardando_consentimento':
    case 'reaberta':
      return 'badge-attention';
    default:
      return 'badge-attention';
  }
}

export function ticketBadge(status: SupportTicket['status']): string {
  switch (status) {
    case 'resolvido':
      return 'badge-success';
    case 'aberto':
      return 'badge-attention';
    case 'em_atendimento':
      return 'badge-info';
    case 'fechado':
      return 'badge-closed';
    default:
      return 'badge-attention';
  }
}

export function courierBadge(status: CourierStatus): string {
  switch (status) {
    case 'aprovado':
      return 'badge-success';
    case 'pendente':
      return 'badge-attention';
    case 'rejeitado':
    case 'inativo':
      return 'badge-closed';
    default:
      return 'badge-closed';
  }
}

export function deliveryBadge(status: DeliveryStatus): string {
  switch (status) {
    case 'entregue':
      return 'badge-success';
    case 'aguardando_entregador':
      return 'badge-attention';
    case 'aceita':
    case 'retirado':
    case 'a_caminho':
      return 'badge-info';
    case 'cancelado':
      return 'badge-error';
    default:
      return 'badge-info';
  }
}

/* Estado vazio (§8.12): ícone 48 px em círculo de 96 px com fundo azul
 * claro, título Headline S, texto Body M e CTA primário abaixo (o CTA
 * fica por conta de quem chama, logo depois do componente). */
export function EmptyState({ title, text, icon }: { title: string; text?: string; icon?: ReactNode }) {
  return (
    <div className="empty card">
      {icon ? <span className="empty-icon" aria-hidden="true">{icon}</span> : null}
      <strong>{title}</strong>
      {text ? <p>{text}</p> : null}
    </div>
  );
}

/* Selo "Aberto agora": verde sólido, texto branco em caixa alta, ponto
 * branco pulsante. Fechado: cinza ("Abre às 18:00"). */
export function OpenBadge({ business }: { business: Business }) {
  const st = openStatus(business.horario);
  return (
    <span className={`badge ${st.aberto ? 'badge-success' : 'badge-closed'}`}>
      <span className="dot" aria-hidden="true" />
      {st.rotulo}
    </span>
  );
}

/* Switch online/offline do motoboy (§8.14): trilho 52×32; online = trilho
 * verde com bolinha branca; offline = trilho cinza. O rótulo muda junto
 * ("Você está online" em verde escuro / "Você está offline"). */
export function AvailabilitySwitch({
  disponivel,
  disabled,
  onToggle,
}: {
  disponivel: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="switch-row">
      <button
        type="button"
        role="switch"
        aria-checked={disponivel}
        aria-label="Disponível para aceitar entregas"
        className="switch"
        disabled={disabled}
        onClick={onToggle}
      >
        <span className="switch-knob" aria-hidden="true" />
      </button>
      <span className={`switch-label${disponivel ? ' online' : ''}`}>
        {disponivel ? 'Você está online' : 'Você está offline'}
      </span>
    </div>
  );
}

/* Cartão de comércio (§8.2): capa 16:9 (foto) ou faixa de 48 px em
 * gradiente azul com o ícone da categoria em branco 32 px; nome Title L;
 * metadados Body S; selo "Aberto agora" + "Verificado"; ações de contato
 * em contorno ("Chat" = §8.1) + favoritar em texto. */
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
      {business.foto_url ? (
        <img className="biz-cover-img" src={business.foto_url} alt="" loading="lazy" />
      ) : (
        <div className="biz-cover-band" aria-hidden="true">
          <CategoryIcon name={category?.icone ?? 'pin'} className="icon" />
        </div>
      )}
      <div className="biz-card-body">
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
            {business.verificado ? <span className="badge badge-new">Verificado</span> : null}
          </span>
        </button>
        <span className="row">
          {wa ? (
            <a
              className="btn btn-outline"
              style={{ flex: 1, minHeight: 48 }}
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
            <a className="btn btn-outline" style={{ flex: 1, minHeight: 48 }} href={telLink(business.telefone) ?? '#'}>
              <IconPhone className="icon" /> Ligar {formatPhone(business.telefone)}
            </a>
          ) : (
            <span className="meta">Contato a confirmar em campo.</span>
          )}
          {onToggleFavorite ? (
            <button
              type="button"
              className="btn btn-text"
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
      </div>
    </article>
  );
}

/* Botões de contato da página do comércio (§9.3): "Ligar" (contorno) +
 * "Chat" (contorno) lado a lado; "Ver no mapa" + "Compartilhar"
 * (contorno) na linha de baixo. */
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
      <div style={{ display: 'flex', gap: 10 }}>
        {wa ? (
          <a
            className="btn btn-outline"
            style={{ flex: 1 }}
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onWhatsappClick}
          >
            <IconChat className="icon" /> Chamar no WhatsApp
          </a>
        ) : null}
        {tel ? (
          <a className="btn btn-outline" style={{ flex: 1 }} href={tel}>
            <IconPhone className="icon" /> Ligar {formatPhone(business.telefone)}
          </a>
        ) : null}
      </div>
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
              <span style={{ color: 'var(--color-on-surface-variant)', fontSize: '0.92rem' }}>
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

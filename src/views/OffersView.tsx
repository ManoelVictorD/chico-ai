import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import { formatCents } from '../lib/money';
import type { Business, Offer, Promotion } from '../lib/types';
import { IconClock, IconTag } from '../components/icons';
import { BusinessCard, EmptyState, SectionTitle } from '../components/ui';

export function OffersView({
  offers,
  favorites,
  onOpenBusiness,
  onToggleFavorite,
}: {
  offers: { offer: Offer; business: Business }[];
  favorites: Set<string>;
  onOpenBusiness: (id: string) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const [promotions, setPromotions] = useState<{ promotion: Promotion; productName: string; business: Business }[]>([]);
  const [promotionsError, setPromotionsError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    repo()
      .listActivePromotions()
      .then((list) => {
        if (vivo) setPromotions(list);
      })
      .catch((err) => {
        if (vivo) setPromotionsError(err instanceof Error ? err.message : 'Não foi possível carregar as promoções.');
      });
    return () => {
      vivo = false;
    };
  }, []);

  return (
    <>
      <SectionTitle
        title="Ofertas do dia"
        sub="O que os comércios da cidade estão oferecendo hoje"
      />

      {/* Promoções com preço menor (desconto % ou preço fixo, com início/fim). */}
      <h3 className="subsection-title" style={{ marginTop: 16, marginBottom: 8 }}>Promoções com preço menor</h3>
      {promotionsError ? (
        <p className="form-error">{promotionsError}</p>
      ) : promotions.length === 0 ? (
        <p className="meta" style={{ margin: '0 0 12px' }}>
          Nenhuma promoção com preço menor agora — quando um comércio baixar um preço por tempo limitado, aparece aqui.
        </p>
      ) : (
        <div style={{ marginBottom: 12 }}>
          {promotions.map(({ promotion, productName, business }) => (
            <div key={promotion.id} className="card offer-card" style={{ marginBottom: 8 }}>
              <strong>{productName}</strong>{' '}
              <span className="badge badge-promo">Promoção</span>
              <p className="meta" style={{ margin: '4px 0 0' }}>
                {business.nome}
                {' · '}
                {promotion.tipo === 'percentual' && promotion.desconto_percentual !== null
                  ? `${promotion.desconto_percentual}% de desconto`
                  : promotion.preco_promocional_centavos !== null
                    ? `por ${formatCents(promotion.preco_promocional_centavos)}`
                    : 'preço promocional'}
              </p>
              <p className="offer-expiry">
                <IconClock className="icon" aria-hidden="true" />
                Válido até{' '}
                {new Date(promotion.data_fim).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
              </p>
              <button type="button" className="btn btn-outline btn-block" style={{ marginTop: 8 }} onClick={() => onOpenBusiness(business.id)}>
                Ver no comércio
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        {offers.length === 0 ? (
          <EmptyState
            icon={<IconTag className="icon" />}
            title="Nenhuma oferta ativa agora."
            text="Quando um comércio publicar uma oferta, ela aparece aqui. Comerciante: publique a sua na aba Cadastrar."
          />
        ) : (
          offers.map(({ offer, business }) => (
            <div key={offer.id} className="card offer-card" style={{ marginBottom: 12 }}>
              <strong style={{ fontSize: '1.15rem' }}>{offer.titulo}</strong>
              {offer.descricao ? <p className="meta" style={{ margin: '4px 0 0' }}>{offer.descricao}</p> : null}
              <p className="offer-expiry">
                <IconClock className="icon" aria-hidden="true" />
                {business.nome} · válido até{' '}
                {new Date(`${offer.valida_ate}T12:00:00`).toLocaleDateString('pt-BR')}
              </p>
              <div style={{ marginTop: 10 }}>
                <BusinessCard
                  business={business}
                  onOpen={() => onOpenBusiness(business.id)}
                  favorite={favorites.has(business.id)}
                  onToggleFavorite={onToggleFavorite}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

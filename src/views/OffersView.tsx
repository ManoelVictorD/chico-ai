import type { Business, Offer } from '../lib/types';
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
  return (
    <>
      <SectionTitle
        title="Ofertas do dia"
        sub="O que os comércios da cidade estão oferecendo hoje"
      />
      <div style={{ marginTop: 12 }}>
        {offers.length === 0 ? (
          <EmptyState
            title="Nenhuma oferta ativa agora."
            text="Quando um comércio publicar uma oferta, ela aparece aqui. Comerciante: publique a sua na aba Cadastrar."
          />
        ) : (
          offers.map(({ offer, business }) => (
            <div key={offer.id} className="card offer-card" style={{ marginBottom: 12 }}>
              <strong style={{ fontSize: '1.15rem' }}>{offer.titulo}</strong>
              {offer.descricao ? <p className="meta" style={{ margin: '4px 0 0' }}>{offer.descricao}</p> : null}
              <p className="validade">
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

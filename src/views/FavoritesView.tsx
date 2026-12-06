import type { Business } from '../lib/types';
import { IconHeart } from '../components/icons';
import { BusinessCard, EmptyState, SectionTitle } from '../components/ui';

export function FavoritesView({
  favorites,
  favoriteIds,
  onOpenBusiness,
  onToggleFavorite,
}: {
  favorites: Business[];
  favoriteIds: Set<string>;
  onOpenBusiness: (id: string) => void;
  onToggleFavorite: (id: string) => void;
}) {
  return (
    <>
      <SectionTitle
        title="Meus favoritos"
        sub="Os comércios que você usa sempre — salvos só neste aparelho, sem conta"
      />
      <div style={{ marginTop: 12 }}>
        {favorites.length === 0 ? (
          <EmptyState
            icon={<IconHeart className="icon" />}
            title="Você ainda não salvou nenhum favorito."
            text="Toque em “Salvar” no comércio que você usa sempre — padaria, farmácia, mercado — e ele aparece aqui."
          />
        ) : (
          favorites.map((b) => (
            <BusinessCard
              key={b.id}
              business={b}
              onOpen={() => onOpenBusiness(b.id)}
              favorite={favoriteIds.has(b.id)}
              onToggleFavorite={onToggleFavorite}
            />
          ))
        )}
      </div>
    </>
  );
}

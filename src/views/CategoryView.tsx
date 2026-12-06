import { useMemo, useState } from 'react';
import type { Business } from '../lib/types';
import { IconCheck, IconClock, IconPin } from '../components/icons';
import { BusinessCard, EmptyState, SectionTitle } from '../components/ui';
import { isOpenNow } from '../lib/hours';

export function CategoryView({
  categoryId,
  categoryName,
  businesses,
  favorites,
  onOpenBusiness,
  onToggleFavorite,
  onBack,
}: {
  categoryId: string;
  /** Nome vindo do banco (categorias criadas por comerciantes não estão na lista fixa). */
  categoryName: string;
  businesses: Business[];
  favorites: Set<string>;
  onOpenBusiness: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onBack: () => void;
}) {
  const [onlyOpen, setOnlyOpen] = useState(false);
  const list = useMemo(() => {
    const all = businesses.filter((b) => b.categoria_id === categoryId);
    if (!onlyOpen) return all;
    const now = new Date();
    return all.filter((b) => isOpenNow(b.horario, now));
  }, [businesses, categoryId, onlyOpen]);

  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        ← Voltar
      </button>
      <SectionTitle
        title={categoryName}
        sub={`${list.length} ${list.length === 1 ? 'comércio' : 'comércios'} em Francisco Dumont`}
      />
      <div className="chip-row" style={{ marginTop: 12 }}>
        <button type="button" className="chip chip-green" aria-pressed={onlyOpen} onClick={() => setOnlyOpen((v) => !v)}>
          {onlyOpen ? (
            <IconCheck className="icon icon-check" aria-hidden="true" />
          ) : (
            <IconClock className="icon" aria-hidden="true" />
          )}
          Só os abertos agora
        </button>
      </div>
      <div style={{ marginTop: 12 }}>
        {list.length === 0 ? (
          <EmptyState
            icon={<IconPin className="icon" />}
            title="Nada por aqui ainda."
            text="Nenhum comércio desta categoria está aberto agora — ou a categoria ainda não tem cadastro. Volte mais tarde."
          />
        ) : (
          list.map((b) => (
            <BusinessCard
              key={b.id}
              business={b}
              onOpen={() => onOpenBusiness(b.id)}
              favorite={favorites.has(b.id)}
              onToggleFavorite={onToggleFavorite}
            />
          ))
        )}
      </div>
    </>
  );
}

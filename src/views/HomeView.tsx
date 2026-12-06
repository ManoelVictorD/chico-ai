import { useMemo, useState } from 'react';
import { repo } from '../api/directory';
import { CATEGORIES, type Business, type BusinessEvent, type CategoryRecord, type Offer } from '../lib/types';
import { CategoryIcon, IconCheck, IconClock, IconPin, IconSearch, IconTag } from '../components/icons';
import { BusinessCard, EmptyState, SectionTitle } from '../components/ui';

export interface HomeProps {
  businesses: Business[];
  categories: CategoryRecord[];
  favorites: Set<string>;
  offers: { offer: Offer; business: Business }[];
  events: BusinessEvent[];
  onOpenBusiness: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onOpenCategory: (id: string) => void;
  onOpenOffers: () => void;
}

export function HomeView({
  businesses,
  categories,
  favorites,
  offers,
  events,
  onOpenBusiness,
  onToggleFavorite,
  onOpenCategory,
  onOpenOffers,
}: HomeProps) {
  const [query, setQuery] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [openNowIds, setOpenNowIds] = useState<Set<string> | null>(null);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of businesses) map.set(b.categoria_id, (map.get(b.categoria_id) ?? 0) + 1);
    return map;
  }, [businesses]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = businesses;
    if (q) {
      const norm = (s: string) =>
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '');
      list = list.filter((b) => {
        const hay = norm(
          [b.nome, b.endereco ?? '', b.bairro ?? '', categories.find((c) => c.id === b.categoria_id)?.nome ?? CATEGORIES.find((c) => c.id === b.categoria_id)?.nome ?? ''].join(' '),
        );
        return q
          .split(/\s+/)
          .every((w) => hay.includes(norm(w)));
      });
    }
    if (onlyOpen && openNowIds) list = list.filter((b) => openNowIds.has(b.id));
    return list;
  }, [businesses, categories, query, onlyOpen, openNowIds]);

  async function toggleOpenOnly() {
    if (!onlyOpen && openNowIds === null) {
      const open = await repo().listOpenNow(new Date());
      setOpenNowIds(new Set(open.map((b) => b.id)));
    }
    setOnlyOpen((v) => !v);
  }

  const searching = query.trim().length > 0;

  return (
    <>
      <div className="search" role="search">
        <IconSearch className="icon search-icon" aria-hidden="true" />
        <input
          id="busca"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Busque padaria, farmácia, pizza..."
          aria-label="Buscar comércio por nome"
          autoComplete="off"
        />
      </div>

      <div className="chip-row">
        <button
          type="button"
          className="chip chip-green"
          aria-pressed={onlyOpen}
          onClick={toggleOpenOnly}
        >
          {onlyOpen ? (
            <IconCheck className="icon icon-check" aria-hidden="true" />
          ) : (
            <IconClock className="icon" aria-hidden="true" />
          )}
          Aberto agora
        </button>
      </div>

      {searching ? (
        <section aria-live="polite">
          <SectionTitle title={`Resultado da busca (${results.length})`} sub={query.trim()} />
          <div style={{ marginTop: 12 }}>
            {results.length === 0 ? (
              <EmptyState
                icon={<IconSearch className="icon" />}
                title="Nada encontrado por aqui."
                text="Tente outra palavra — ou cadastre o comércio que falta. O app cresce com a cidade."
              />
            ) : (
              results.map((b) => (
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
        </section>
      ) : businesses.length === 0 ? (
        <section style={{ marginTop: 16 }}>
          <EmptyState
            icon={<IconPin className="icon" />}
            title="O comércio da cidade começa aqui"
            text="O Chico Aí está começando e ainda não há comércios cadastrados. É você que faz a lista crescer: se você tem um negócio em Francisco Dumont, cadastre-o — é grátis e leva poucos minutos. O cadastro passa por uma aprovação rápida do administrador e aí seu comércio aparece aqui."
          />
          <a className="btn btn-primary btn-block" style={{ marginTop: 12 }} href="#/comerciante">
            Cadastrar meu negócio
          </a>
        </section>
      ) : (
        <>
          <section>
            <SectionTitle title="O que você procura?" sub="Tudo de Francisco Dumont num só lugar" />
            <div className="chip-row chip-scroll" style={{ marginTop: 12 }}>
              {categories.map((c) => {
                const count = counts.get(c.id) ?? 0;
                if (count === 0) return null;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className="chip"
                    onClick={() => onOpenCategory(c.id)}
                  >
                    <CategoryIcon name={c.icone} className="icon" />
                    {c.nome}
                  </button>
                );
              })}
            </div>
          </section>

          {offers.length > 0 ? (
            <section>
              <SectionTitle title="Ofertas do dia" sub="Publicadas pelos comércios da cidade" />
              <div className="offer-scroll">
                {offers.slice(0, 3).map(({ offer, business }) => (
                  <div key={offer.id} className="card offer-card">
                    <div className="offer-mini">
                      {offer.foto_url ? (
                        <img className="offer-thumb" src={offer.foto_url} alt="" loading="lazy" />
                      ) : (
                        <span className="offer-thumb" aria-hidden="true">
                          <IconTag className="icon" />
                        </span>
                      )}
                      <div className="offer-mini-body">
                        <span className="badge badge-promo">Promoção</span>
                        <strong style={{ marginTop: 6 }}>{offer.titulo}</strong>
                        <p className="meta" style={{ margin: '4px 0 0' }}>
                          {business.nome} · válido até{' '}
                          {new Date(`${offer.valida_ate}T12:00:00`).toLocaleDateString('pt-BR')}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-text"
                style={{ marginTop: 4, alignSelf: 'flex-start' }}
                onClick={onOpenOffers}
              >
                <IconTag className="icon" /> Ver todas as ofertas
              </button>
            </section>
          ) : null}

          {events.length > 0 ? (
            <section>
              <SectionTitle title="Na cidade" sub="Eventos e datas que movimentam o comércio" />
              <div style={{ marginTop: 12 }}>
                {events.map((ev) => (
                  <div key={ev.id} className="card">
                    <strong>{ev.titulo}</strong>
                    <p className="meta" style={{ margin: '4px 0 0' }}>
                      {ev.data_texto}
                      {ev.local ? ` · ${ev.local}` : ''}
                    </p>
                    {ev.descricao ? (
                      <p className="meta" style={{ margin: '4px 0 0' }}>
                        {ev.descricao}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section>
            <SectionTitle
              title="Perto de você, agora"
              sub="Comércios com o horário de hoje — toque para ver o contato"
            />
            <div style={{ marginTop: 12 }}>
              {businesses.slice(0, 5).map((b) => (
                <BusinessCard
                  key={b.id}
                  business={b}
                  onOpen={() => onOpenBusiness(b.id)}
                  favorite={favorites.has(b.id)}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
            </div>
            <p className="meta" style={{ marginTop: 12 }}>
              {businesses.length} comércios no ar. A lista cresce com o cadastro
              dos próprios comerciantes — cada comércio é cadastrado pelo dono e
              aprovado pelo administrador.
            </p>
          </section>
        </>
      )}
    </>
  );
}

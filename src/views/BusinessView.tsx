import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import { adminWaLink } from '../lib/config';
import { formatPhone, mapsLink } from '../lib/contacts';
import { formatCents } from '../lib/money';
import { categoryById, type Business, type Offer, type PrecoVigente, type Product, type Promotion } from '../lib/types';
import { CategoryIcon, IconCart, IconClock, IconHeart, IconMinus, IconPlus, IconShare, IconTag } from '../components/icons';
import { ContactButtons, HoursBlock, OpenBadge } from '../components/ui';

export function BusinessView({
  business,
  offers,
  favorite,
  cartQtyByProduct,
  onBack,
  onFavoriteChange,
  onAddToCart,
  onSetQty,
}: {
  business: Business;
  offers: Offer[];
  favorite: boolean;
  /** Quantidade de cada produto já no carrinho (para o stepper). */
  cartQtyByProduct: Record<string, number>;
  onBack: () => void;
  onFavoriteChange: (id: string, nowFavorite: boolean) => void;
  onAddToCart: (product: Product) => void;
  onSetQty: (product: Product, qty: number) => void;
}) {
  const [shared, setShared] = useState(false);
  const [tab, setTab] = useState<'cardapio' | 'info'>('cardapio');
  const [products, setProducts] = useState<Product[] | null>(null);
  const [productsError, setProductsError] = useState<string | null>(null);
  // Preço vigente de cada produto (o servidor é a autoridade: se há
  // promoção ativa, o vigente é o promocional; senão, o do catálogo).
  const [precos, setPrecos] = useState<Record<string, PrecoVigente>>({});
  const [promocoes, setPromocoes] = useState<{ promotion: Promotion; productName: string }[]>([]);
  const category = categoryById(business.categoria_id);
  const mapsUrl = mapsLink(business);

  useEffect(() => {
    let alive = true;
    repo()
      .listProductsOfBusiness(business.id)
      .then((list) => {
        if (alive) setProducts(list);
      })
      .catch((err) => {
        if (alive) setProductsError(err instanceof Error ? err.message : 'Não foi possível carregar o catálogo.');
      });
    return () => {
      alive = false;
    };
  }, [business.id]);

  // Preços vigentes + promoções ativas (para o preço riscado e a seção).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await repo().listProductsOfBusiness(business.id);
        const vigentes = await Promise.all(list.map((p) => repo().getPrecoVigente(p.id).catch(() => null)));
        if (!alive) return;
        const map: Record<string, PrecoVigente> = {};
        list.forEach((p, i) => {
          if (vigentes[i]) map[p.id] = vigentes[i] as PrecoVigente;
        });
        setPrecos(map);
        setPromocoes(await repo().listActivePromotionsOfBusiness(business.id));
      } catch {
        // Sem preço vigente, o catálogo mostra o preço do produto — o
        // servidor recalcula tudo no pedido mesmo assim.
      }
    })();
    return () => {
      alive = false;
    };
  }, [business.id]);

  /** Preço que o cliente paga agora (promocional, se houver). */
  function precoExibido(p: Product): { atual: number; original: number | null } {
    const vigente = precos[p.id];
    if (vigente && vigente.preco_centavos < p.preco_centavos) {
      return { atual: vigente.preco_centavos, original: p.preco_centavos };
    }
    return { atual: p.preco_centavos, original: null };
  }

  // Itens no carrinho DESTE comércio (para a barra fixa "Ver carrinho").
  const totalQty = Object.values(cartQtyByProduct).reduce((a, b) => a + b, 0);
  const totalValor = (products ?? []).reduce((acc, p) => {
    const qty = cartQtyByProduct[p.id] ?? 0;
    return qty > 0 ? acc + qty * precoExibido(p).atual : acc;
  }, 0);

  async function handleShare() {
    const url = `${window.location.origin}${window.location.pathname}#/negocio/${business.id}`;
    const text = `${business.nome} — ${category?.nome ?? ''} em Francisco Dumont (Chico Aí)`;
    if (navigator.share) {
      try {
        await navigator.share({ title: business.nome, text, url });
        return;
      } catch {
        // Usuário cancelou o compartilhamento — cai para copiar o link.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShared(true);
      window.setTimeout(() => setShared(false), 3000);
    } catch {
      window.prompt('Copie o link do comércio:', url);
    }
  }

  async function handleToggleFavorite() {
    const nowFav = await repo().toggleFavorite(business.id);
    onFavoriteChange(business.id, nowFav);
  }

  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        ← Voltar
      </button>

      <div className="biz-hero">
        {business.foto_url ? (
          <img className="biz-cover-img" src={business.foto_url} alt="" />
        ) : (
          <div className="biz-cover-band" aria-hidden="true">
            <CategoryIcon name={category?.icone ?? 'pin'} className="icon" />
          </div>
        )}
        <div className="biz-hero-body">
          <h2>{business.nome}</h2>
          <p className="meta">
            {category?.nome ?? business.categoria_id}
            {business.bairro ? ` · ${business.bairro}` : ''}
            {business.tempo_preparo_min ? ` · preparo ~${business.tempo_preparo_min} min` : ''}
          </p>
          <div className="row">
            <OpenBadge business={business} />
            {business.verificado ? <span className="badge badge-new">Verificado</span> : null}
          </div>
        </div>
      </div>

      <div className="card">
        <ContactButtons
          business={business}
          onWhatsappClick={() => {
            void repo().recordWhatsappClick(business.id);
          }}
          onShare={handleShare}
        />
        {shared ? <p className="form-ok" style={{ marginTop: 10 }}>Link copiado!</p> : null}
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <button
            type="button"
            className="btn btn-text"
            style={{ flex: 1 }}
            aria-pressed={favorite}
            onClick={handleToggleFavorite}
          >
            <IconHeart className="icon" /> {favorite ? 'Salvo nos favoritos' : 'Salvar nos favoritos'}
          </button>
        </div>
      </div>

      {/* Abas (§9.3): Cardápio = catálogo + promoções + ofertas;
          Informações = dados do comércio + "Sobre este cadastro". */}
      <div className="tabs" role="tablist" aria-label="Seções do comércio" style={{ marginTop: 16 }}>
        <button type="button" className="tab" role="tab" aria-selected={tab === 'cardapio'} onClick={() => setTab('cardapio')}>
          Cardápio
        </button>
        <button type="button" className="tab" role="tab" aria-selected={tab === 'info'} onClick={() => setTab('info')}>
          Informações
        </button>
      </div>

      {tab === 'cardapio' ? (
        <>
      {/* Catálogo do marketplace — produtos com preço e pedido no app. */}
      <section aria-label="Catálogo">
        <h3 className="subsection-title" style={{ marginBottom: 4 }}>
          Cardápio &amp; produtos
        </h3>
        <p className="section-sub" style={{ marginBottom: 12 }}>
          Peça pelo app e pague por Pix ou na entrega.
        </p>
        {productsError ? (
          <p className="form-error">{productsError}</p>
        ) : products === null ? (
          <div className="card">
            <p className="meta" style={{ margin: 0 }}>Carregando catálogo…</p>
          </div>
        ) : products.length === 0 ? (
          <div className="card">
            <p className="meta" style={{ margin: 0 }}>
              Este comércio ainda não montou o catálogo aqui. Chame no WhatsApp para pedir
              — ou, se você é o dono, cadastre os produtos no painel do comerciante.
            </p>
          </div>
        ) : (
          products.map((p) => {
            const qty = cartQtyByProduct[p.id] ?? 0;
            const preco = precoExibido(p);
            return (
              <div key={p.id} className="card product-row">
                {p.foto_url ? (
                  <img className="offer-thumb" src={p.foto_url} alt="" loading="lazy" />
                ) : (
                  <span className="offer-thumb" aria-hidden="true">
                    <IconTag className="icon" />
                  </span>
                )}
                <div className="product-info">
                  <strong>{p.nome}</strong>
                  {p.descricao ? <p className="meta">{p.descricao}</p> : null}
                  {preco.original !== null ? (
                    <span className="product-price">
                      <s style={{ color: 'var(--color-on-surface-variant)', marginRight: 8 }}>{formatCents(preco.original)}</s>
                      {formatCents(preco.atual)}{' '}
                      <span className="badge badge-promo">Promoção</span>
                    </span>
                  ) : (
                    <span className="product-price">{formatCents(preco.atual)}</span>
                  )}
                </div>
                {qty === 0 ? (
                  <button
                    type="button"
                    className="btn btn-primary product-add"
                    onClick={() => onAddToCart({ ...p, preco_centavos: preco.atual })}
                    aria-label={`Adicionar ${p.nome} ao carrinho`}
                  >
                    <IconCart className="icon" /> Adicionar
                  </button>
                ) : (
                  <div className="qty-stepper" role="group" aria-label={`Quantidade de ${p.nome}`}>
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => onSetQty(p, qty - 1)}
                      aria-label={`Remover um ${p.nome}`}
                    >
                      <IconMinus className="icon" />
                    </button>
                    <span className="qty-num" aria-live="polite">{qty}</span>
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => onSetQty(p, qty + 1)}
                      aria-label={`Adicionar mais um ${p.nome}`}
                    >
                      <IconPlus className="icon" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Promoções ativas do comércio (desconto % ou preço fixo). */}
      {promocoes.length > 0 ? (
        <section aria-label="Promoções" style={{ marginTop: 16 }}>
          <h3 className="subsection-title" style={{ marginBottom: 4 }}>Promoções</h3>
          <p className="section-sub" style={{ marginBottom: 12 }}>
            Preços com desconto por tempo limitado — o preço riscado é o normal.
          </p>
          {promocoes.map(({ promotion, productName }) => {
            const produto = products?.find((p) => p.id === promotion.product_id) ?? null;
            const original = produto?.preco_centavos ?? null;
            const promo =
              promotion.tipo === 'preco_fixo'
                ? promotion.preco_promocional_centavos
                : original !== null && promotion.desconto_percentual !== null
                  ? Math.round((original * (100 - promotion.desconto_percentual)) / 100)
                  : null;
            return (
              <div key={promotion.id} className="card offer-card" style={{ marginBottom: 8 }}>
                <strong>{productName}</strong>
                {promo !== null && original !== null ? (
                  <p style={{ margin: '4px 0 0' }}>
                    <s style={{ color: 'var(--color-on-surface-variant)', marginRight: 8 }}>{formatCents(original)}</s>
                    <strong>{formatCents(promo)}</strong>{' '}
                    <span className="badge badge-promo">Promoção</span>
                  </p>
                ) : null}
                <p className="offer-expiry">
                  <IconClock className="icon" aria-hidden="true" />
                  Válido até {new Date(promotion.data_fim).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  {promotion.limite !== null ? ` · restam ${Math.max(0, promotion.limite - promotion.usados)} de ${promotion.limite} unidades` : ''}
                </p>
              </div>
            );
          })}
        </section>
      ) : null}

      {offers.length > 0 ? (
        <div className="card" style={{ marginTop: 16 }}>
          <h3 className="subsection-title" style={{ marginBottom: 8 }}>
            Ofertas deste comércio
          </h3>
          {offers.map((o) => (
            <div key={o.id} className="card offer-card" style={{ marginTop: 8 }}>
              <strong>{o.titulo}</strong>{' '}
              <span className="badge badge-promo">Promoção</span>
              {o.descricao ? <p className="meta" style={{ margin: '4px 0 0' }}>{o.descricao}</p> : null}
              <p className="offer-expiry">
                <IconClock className="icon" aria-hidden="true" />
                Válido até {new Date(`${o.valida_ate}T12:00:00`).toLocaleDateString('pt-BR')}
              </p>
            </div>
          ))}
        </div>
      ) : null}
        </>
      ) : (
        <>
      <div className="card">
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>
          Informações
        </h3>
        <dl style={{ margin: 0 }}>
          {business.descricao ? (
            <div className="kv">
              <dt>Sobre</dt>
              <dd>{business.descricao}</dd>
            </div>
          ) : null}
          {business.endereco ? (
            <div className="kv">
              <dt>Endereço</dt>
              <dd>
                {business.endereco}
                {business.bairro ? ` — ${business.bairro}` : ''}
                <br />
                <a href={mapsUrl} target="_blank" rel="noopener noreferrer">
                  Ver no mapa
                </a>
              </dd>
            </div>
          ) : null}
          {business.telefone ? (
            <div className="kv">
              <dt>Telefone</dt>
              <dd>{formatPhone(business.telefone)}</dd>
            </div>
          ) : null}
          {business.instagram ? (
            <div className="kv">
              <dt>Instagram</dt>
              <dd>
                <a href={business.instagram} target="_blank" rel="noopener noreferrer">
                  Abrir Instagram
                </a>
              </dd>
            </div>
          ) : null}
          {business.facebook ? (
            <div className="kv">
              <dt>Facebook</dt>
              <dd>
                <a href={business.facebook} target="_blank" rel="noopener noreferrer">
                  Abrir Facebook
                </a>
              </dd>
            </div>
          ) : null}
          {business.website ? (
            <div className="kv">
              <dt>Site</dt>
              <dd>
                <a href={business.website} target="_blank" rel="noopener noreferrer">
                  Abrir site
                </a>
              </dd>
            </div>
          ) : null}
          <HoursBlock business={business} />
        </dl>
      </div>

      <div className="card">
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>
          Sobre este cadastro
        </h3>
        <p className="meta" style={{ margin: 0 }}>
          Fonte: {business.fonte ?? 'cadastro do comerciante'}.
          {business.observacao ? ` ${business.observacao}` : ''}
        </p>
        <p className="meta" style={{ margin: '8px 0 0' }}>
          Informação errada? Toque em “Informação errada?” abaixo — o admin corrige.
        </p>
        <a
          className="btn btn-text"
          style={{ marginTop: 10 }}
          href={adminWaLink(`Olá! No Chico Aí, o cadastro do ${business.nome} tem uma informação errada: `)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <IconShare className="icon" /> Informação errada?
        </a>
      </div>
        </>
      )}

      {/* Barra fixa do carrinho (§9.3): só com itens deste comércio. */}
      {totalQty > 0 ? (
        <>
          <div className="cart-bar" role="status">
            <div className="total">
              <span>{totalQty} {totalQty === 1 ? 'item' : 'itens'} · total</span>
              <strong>{formatCents(totalValor)}</strong>
            </div>
            <a className="btn btn-primary" href="#/carrinho">Ver carrinho</a>
          </div>
          <div style={{ height: 64 }} aria-hidden="true" />
        </>
      ) : null}
    </>
  );
}

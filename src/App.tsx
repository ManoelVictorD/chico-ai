// Chico Aí — shell do app: roteamento por hash (#/), carregamento dos dados,
// carrinho (persistido no aparelho), navegação inferior e rodapé.
// O app é ONLINE e EXIGE o Supabase: sem VITE_SUPABASE_URL +
// VITE_SUPABASE_ANON_KEY, mostra a tela de "configuração pendente" e não
// chama o back-end. O app nasce VAZIO (sem comércios) — os comércios
// entram por cadastro do próprio comerciante, aprovado pelo admin.
// Rotas: #/ (início) · #/categoria/:id · #/negocio/:id · #/ofertas ·
// #/favoritos · #/carrinho · #/pedidos · #/comerciante (cadastro) ·
// #/painel (comerciante) · #/admin · #/conta · #/privacidade ·
// #/entregador (cadastro de motoboy) · #/painel-entregador (motoboy) ·
// #/ajuda (FAQ + suporte) · #/meus-cupons (cupons do cliente).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { repo } from './api/directory';
import { authAvailable, getCurrentUser, signOut, type AuthUser } from './api/auth';
import { isCurrentSessionRevoked, registerSession, startInactivityWatch, touchSession } from './lib/session';
import { isSupabaseConfigured, getSupabase } from './lib/supabase';
import { lerRetornoMercadoPago } from './lib/mercadopago';
import { desbloquearSom, tocarSomNotificacao, somParaTipoNotificacao } from './utils/som-notificacao';
import { CITY_NAME } from './lib/config';
import {
  addToCart,
  cartCount,
  parseCart,
  serializeCart,
  setCartQty,
  EMPTY_CART,
  type CartState,
} from './lib/cart';
import { CATEGORIES, type Business, type BusinessEvent, type CategoryRecord, type Offer, type Order, type Product } from './lib/types';
import { IconBell, IconCart, IconHeart, IconHome, IconSearch, IconTag, IconUser } from './components/icons';
import { HomeView } from './views/HomeView';
import { CategoryView } from './views/CategoryView';
import { BusinessView } from './views/BusinessView';
import { OffersView } from './views/OffersView';
import { FavoritesView } from './views/FavoritesView';
import { MerchantView } from './views/MerchantView';
import { CartView, OrderConfirmationView } from './views/CartView';
import { OrdersView } from './views/OrdersView';
import { MerchantPanelView } from './views/MerchantPanelView';
import { AdminView } from './views/AdminView';
import { AuthView } from './views/AuthView';
import { PrivacyView } from './views/PrivacyView';
import { HelpView } from './views/HelpView';
import { CouponsView } from './views/CouponsView';
import { CourierView } from './views/CourierView';
import { CourierPanelView } from './views/CourierPanelView';

type Route =
  | { name: 'home' }
  | { name: 'category'; id: string }
  | { name: 'business'; id: string }
  | { name: 'offers' }
  | { name: 'favorites' }
  | { name: 'cart' }
  | { name: 'orders' }
  | { name: 'merchant' }
  | { name: 'panel' }
  | { name: 'admin' }
  | { name: 'account' }
  | { name: 'privacy' }
  | { name: 'courier' }
  | { name: 'courier-panel' }
  | { name: 'help' }
  | { name: 'coupons' };

const CART_KEY = 'chico-ai:carrinho';

// A decisão "back-end configurado?" é tomada UMA VEZ, no carregamento do
// app — nunca reavaliada a cada render. Quando as chaves ESTÃO presentes,
// a tela de "Configuração pendente" NUNCA aparece (nem piscando entre
// rotas): enquanto carrega, o app mostra o estado "Abrindo…" com spinner.
// A tela de pendente só existe quando as chaves realmente faltam.
const SUPABASE_CONFIGURED = isSupabaseConfigured();

function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return { name: 'home' };
  switch (parts[0]) {
    case 'categoria':
      return { name: 'category', id: decodeURIComponent(parts[1] ?? '') };
    case 'negocio':
      return { name: 'business', id: decodeURIComponent(parts[1] ?? '') };
    case 'ofertas':
      return { name: 'offers' };
    case 'favoritos':
      return { name: 'favorites' };
    case 'carrinho':
      return { name: 'cart' };
    case 'pedidos':
      return { name: 'orders' };
    case 'comerciante':
      return { name: 'merchant' };
    case 'painel':
      return { name: 'panel' };
    case 'admin':
      return { name: 'admin' };
    case 'conta':
      return { name: 'account' };
    case 'privacidade':
      return { name: 'privacy' };
    case 'entregador':
      return { name: 'courier' };
    case 'painel-entregador':
      return { name: 'courier-panel' };
    case 'ajuda':
      return { name: 'help' };
    case 'meus-cupons':
      return { name: 'coupons' };
    default:
      return { name: 'home' };
  }
}

function navigate(hash: string) {
  window.location.hash = hash;
  window.scrollTo({ top: 0 });
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [offers, setOffers] = useState<{ offer: Offer; business: Business }[]>([]);
  const [events, setEvents] = useState<BusinessEvent[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [cart, setCart] = useState<CartState>(() => parseCart(localStorage.getItem(CART_KEY)));
  const [toast, setToast] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<{ order: Order; pixCopiaCola: string | null; mpError?: string | null } | null>(null);
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myBusinesses, setMyBusinesses] = useState<Business[]>([]);
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null);

  const favorites = useMemo(
    () => businesses.filter((b) => favoriteIds.has(b.id)),
    [businesses, favoriteIds],
  );
  const cartBusiness = useMemo(
    () => (cart.businessId ? (businesses.find((b) => b.id === cart.businessId) ?? null) : null),
    [cart.businessId, businesses],
  );
  const cartQtyByProduct = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart.items) map[item.product_id] = item.quantidade;
    return map;
  }, [cart]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshDirectory = useCallback(async () => {
    const [biz, cats, ofs, evs, favs] = await Promise.all([
      repo().listActiveBusinesses(),
      repo().listCategories(),
      repo().listActiveOffers(),
      repo().listEvents(),
      repo().listFavorites(),
    ]);
    setBusinesses(biz);
    setCategories(cats.length > 0 ? cats : CATEGORIES.map((c) => ({ id: c.id, nome: c.nome, icone: c.icone, ordem: c.ordem })));
    setOffers(ofs);
    setEvents(evs);
    setFavoriteIds(new Set(favs.map((b) => b.id)));
  }, []);

  useEffect(() => {
    let alive = true;
    // Sem Supabase configurado o app NÃO funciona: mostra a tela de
    // "configuração pendente" e não chama o back-end (nada de fingir
    // que funciona offline — o back-end faz parte do app).
    if (!SUPABASE_CONFIGURED) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        await refreshDirectory();
        if (authAvailable()) {
          const u = await getCurrentUser();
          if (alive) setUser(u);
        }
      } catch (err) {
        if (alive) setLoadError(err instanceof Error ? err.message : 'Não foi possível abrir o app.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshDirectory]);

  // Controles de sessão (alternativa gratuita aos controles Pro do
  // Supabase — ver src/lib/session.ts): timeout de inatividade (30 min),
  // registro da sessão deste aparelho (heartbeat de 5 min) e saída
  // automática se a sessão for revogada em outro aparelho ("Encerrar
  // outras sessões" na tela da conta). Tudo fail open: nada aqui impede
  // o login ou o uso do app se a tabela de sessões não existir.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const userId = user.id;
    void registerSession(userId);
    const heartbeat = window.setInterval(() => {
      void touchSession(userId);
    }, 5 * 60 * 1000);
    const stopWatch = startInactivityWatch(() => {
      void signOut().finally(() => {
        if (cancelled) return;
        setUser(null);
        showToast('Sua sessão foi encerrada por inatividade. Entre novamente para continuar.');
      });
    });
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void isCurrentSessionRevoked(userId).then((revoked) => {
        if (!revoked || cancelled) return;
        void signOut().finally(() => {
          setUser(null);
          showToast('Você saiu em outro aparelho. Entre novamente.');
        });
      });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      stopWatch();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user, showToast]);

  // Retorno do Mercado Pago (após pagar com cartão): o webhook é quem
  // confirma o pagamento de fato — aqui só avisamos o cliente. O status
  // do pedido vem do banco (tela "Meus pedidos").
  useEffect(() => {
    const retorno = lerRetornoMercadoPago(window.location.hash);
    if (!retorno) return;
    showToast(
      retorno === 'aprovado'
        ? 'Pagamento aprovado! O comércio já recebeu seu pedido.'
        : retorno === 'pendente'
          ? 'Pagamento pendente no Mercado Pago — acompanhe em "Meus pedidos".'
          : 'O pagamento não foi aprovado. Tente de novo ou escolha outra forma de pagar.',
    );
    // Limpa o parâmetro da URL para não repetir o aviso.
    window.history.replaceState(null, '', window.location.pathname + '#/pedidos');
  }, [showToast]);

  // Roteamento por hash (o PWA é uma SPA; o hash funciona no GitHub Pages).
  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Prompt de instalação (PWA) — o navegador dispara quando o app é instalável.
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  // Som de notificações (decisão do Manoel, ~15:01): quando uma notificação
  // chega (novo pedido, mudança de status, mensagem, reclamação, resolução),
  // o app toca um som curto — além da notificação visual. O som é gerado
  // pela Web Audio API (sem arquivo, sem copyright). No iOS o áudio só toca
  // depois de uma interação do usuário (política do Safari) — por isso o
  // primeiro toque/clique "desbloqueia" o áudio. O som respeita o modo
  // silencioso do aparelho e a configuração do usuário (#/conta).
  useEffect(() => {
    const desbloquear = () => desbloquearSom();
    window.addEventListener('pointerdown', desbloquear);
    return () => window.removeEventListener('pointerdown', desbloquear);
  }, []);

  useEffect(() => {
    if (!user || !SUPABASE_CONFIGURED) return;
    const client = getSupabase();
    if (!client) return;
    // Assina as notificações DO USUÁRIO (INSERT) — o RLS garante que só as
    // dele chegam. Cada notificação nova toca o som do tipo dela.
    const canal = client
      .channel(`notificacoes:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => {
          const tipo = (payload.new as { tipo?: string } | null)?.tipo ?? '';
          tocarSomNotificacao(somParaTipoNotificacao(tipo));
        },
      )
      .subscribe();
    return () => {
      void client.removeChannel(canal);
    };
  }, [user]);

  // Persistir o carrinho no aparelho.
  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, serializeCart(cart));
    } catch {
      // localStorage indisponível — o carrinho vive só na sessão.
    }
  }, [cart]);

  // Carregar pedidos quando abrir "Meus pedidos".
  useEffect(() => {
    if (route.name !== 'orders') return;
    repo()
      .listMyOrders()
      .then(setMyOrders)
      .catch(() => setMyOrders([]));
  }, [route.name]);

  // Carregar "meus negócios" quando abrir o painel.
  useEffect(() => {
    if (route.name !== 'panel') return;
    repo()
      .listMyBusinesses()
      .then(setMyBusinesses)
      .catch(() => setMyBusinesses([]));
  }, [route.name, user]);

  async function handleToggleFavorite(id: string) {
    // Favorito exige conta (fica salvo na conta, em mais de um aparelho).
    if (!user) {
      showToast('Entre com sua conta para favoritar — é grátis.');
      navigate('#/conta');
      return;
    }
    try {
      const nowFav = await repo().toggleFavorite(id);
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (nowFav) next.add(id);
        else next.delete(id);
        return next;
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Não foi possível salvar o favorito.');
    }
  }

  function handleAddToCart(product: Product) {
    const business = businesses.find((b) => b.id === product.business_id);
    const { cart: next, replaced } = addToCart(cart, product, business?.nome ?? 'Comércio');
    setCart(next);
    showToast(replaced ? `Carrinho trocado para ${business?.nome ?? 'o novo comércio'}.` : `${product.nome} no carrinho.`);
  }

  function handleSetQty(product: Product, qty: number) {
    setCart((prev) => setCartQty(prev, product.id, qty));
  }

  function handleSetQtyById(productId: string, qty: number) {
    setCart((prev) => setCartQty(prev, productId, qty));
  }

  // Preços do carrinho atualizados pelo servidor (quando uma promoção
  // expirou entre ver o catálogo e fechar o pedido): o Carrinho revalida
  // os preços antes de confirmar e chama isto com os preços vigentes.
  function handleUpdateCartPrices(prices: Record<string, number>) {
    setCart((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        prices[it.product_id] !== undefined ? { ...it, preco_centavos: prices[it.product_id] } : it,
      ),
    }));
  }

  function handleOrderPlaced(order: Order, pixCopiaCola: string | null, mpError?: string | null) {
    setLastOrder({ order, pixCopiaCola, mpError });
    setCart(EMPTY_CART);
    setMyOrders((prev) => [order, ...prev]);
  }

  function handleInstall() {
    const prompt = installPrompt as (Event & { prompt?: () => Promise<void> }) | null;
    if (prompt?.prompt) {
      void prompt.prompt();
      setInstallPrompt(null);
    }
  }

  const categoryName = (id: string) =>
    categories.find((c) => c.id === id)?.nome ?? CATEGORIES.find((c) => c.id === id)?.nome ?? id;

  const business = route.name === 'business' ? businesses.find((b) => b.id === route.id) : undefined;
  const businessRouteId = route.name === 'business' ? route.id : null;
  const businessOffers =
    route.name === 'business' ? offers.filter((o) => o.business.id === route.id).map((o) => o.offer) : [];

  // Registrar visualização ao abrir um comércio.
  useEffect(() => {
    if (businessRouteId) {
      void repo().recordView(businessRouteId);
    }
  }, [businessRouteId]);

  const navItems = [
    { hash: '#/', label: 'Início', icon: IconHome, current: route.name === 'home' },
    { hash: '#/ofertas', label: 'Ofertas', icon: IconTag, current: route.name === 'offers' },
    { hash: '#/carrinho', label: 'Carrinho', icon: IconCart, current: route.name === 'cart', badge: cartCount(cart) },
    { hash: '#/favoritos', label: 'Favoritos', icon: IconHeart, current: route.name === 'favorites' },
    { hash: '#/conta', label: 'Conta', icon: IconUser, current: route.name === 'account' || route.name === 'panel' || route.name === 'admin' || route.name === 'courier' || route.name === 'courier-panel' },
  ];

  /* Header (§8.5): a busca leva à home e foca o campo de busca; o sino
   * leva aos pedidos, onde aparecem as atualizações (status, mensagens). */
  function handleSearchClick() {
    navigate('#/');
    window.setTimeout(() => {
      document.getElementById('busca')?.focus();
    }, 300);
  }

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>Chico Aí</h1>
          <span className="city">{CITY_NAME}</span>
        </div>
        <div className="header-actions">
          <button type="button" aria-label="Buscar comércio" onClick={handleSearchClick}>
            <IconSearch className="icon" />
          </button>
          <button type="button" aria-label="Avisos de pedidos" onClick={() => navigate('#/pedidos')}>
            <IconBell className="icon" />
          </button>
        </div>
      </header>

      <main className="main">
        {!SUPABASE_CONFIGURED ? (
          <div className="card">
            <h2 className="section-title" style={{ marginBottom: 8 }}>Configuração pendente</h2>
            <p className="meta" style={{ margin: 0 }}>
              O Chico Aí é um aplicativo online e precisa do back-end configurado
              para funcionar (banco de dados, login e pedidos). O back-end ainda
              não foi ligado neste ambiente — sem ele, o app não finge que
              funciona: nenhum comércio aparece e nenhum pedido pode ser feito.
              Se você é o administrador, configure as variáveis{' '}
              <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code>{' '}
              (guia em <code>supabase/README.md</code>) e recarregue a página.
            </p>
            <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => window.location.reload()}>
              Tentar de novo
            </button>
          </div>
        ) : loading ? (
          <div className="card" role="status" aria-live="polite">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="spinner" aria-hidden="true" />
              <p className="meta" style={{ margin: 0 }}>Abrindo o comércio da cidade…</p>
            </div>
          </div>
        ) : loadError ? (
          <div className="card">
            <p className="form-error">{loadError}</p>
            <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => window.location.reload()}>
              Tentar de novo
            </button>
          </div>
        ) : (
          <>
            {installPrompt ? (
              <div className="install-banner">
                <p>Instale o Chico Aí na tela inicial — abre como app, direto no seu celular.</p>
                <button type="button" className="btn btn-primary" onClick={handleInstall}>
                  Instalar o app
                </button>
              </div>
            ) : null}

            {route.name === 'home' ? (
              <HomeView
                businesses={businesses}
                categories={categories}
                favorites={favoriteIds}
                offers={offers}
                events={events}
                onOpenBusiness={(id) => navigate(`#/negocio/${id}`)}
                onToggleFavorite={handleToggleFavorite}
                onOpenCategory={(id) => navigate(`#/categoria/${id}`)}
                onOpenOffers={() => navigate('#/ofertas')}
              />
            ) : null}

            {route.name === 'category' ? (
              <CategoryView
                categoryId={route.id}
                categoryName={categoryName(route.id)}
                businesses={businesses}
                favorites={favoriteIds}
                onOpenBusiness={(id) => navigate(`#/negocio/${id}`)}
                onToggleFavorite={handleToggleFavorite}
                onBack={() => navigate('#/')}
              />
            ) : null}

            {route.name === 'business' ? (
              business ? (
                <BusinessView
                  business={business}
                  offers={businessOffers}
                  favorite={favoriteIds.has(business.id)}
                  cartQtyByProduct={cartQtyByProduct}
                  onBack={() => navigate('#/')}
                  onFavoriteChange={(id, nowFav) => {
                    setFavoriteIds((prev) => {
                      const next = new Set(prev);
                      if (nowFav) next.add(id);
                      else next.delete(id);
                      return next;
                    });
                  }}
                  onAddToCart={handleAddToCart}
                  onSetQty={handleSetQty}
                />
              ) : (
                <div className="card">
                  <p className="meta" style={{ margin: 0 }}>Comércio não encontrado — pode ter sido removido ou ainda não aprovado.</p>
                  <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => navigate('#/')}>
                    Voltar ao início
                  </button>
                </div>
              )
            ) : null}

            {route.name === 'offers' ? (
              <OffersView
                offers={offers}
                favorites={favoriteIds}
                onOpenBusiness={(id) => navigate(`#/negocio/${id}`)}
                onToggleFavorite={handleToggleFavorite}
              />
            ) : null}

            {route.name === 'favorites' ? (
              <FavoritesView
                favorites={favorites}
                favoriteIds={favoriteIds}
                onOpenBusiness={(id) => navigate(`#/negocio/${id}`)}
                onToggleFavorite={handleToggleFavorite}
              />
            ) : null}

            {route.name === 'cart' ? (
              lastOrder ? (
                <OrderConfirmationView
                  order={lastOrder.order}
                  business={businesses.find((b) => b.id === lastOrder.order.business_id) ?? null}
                  pixCopiaCola={lastOrder.pixCopiaCola}
                  mpError={lastOrder.mpError ?? null}
                  onBackHome={() => {
                    setLastOrder(null);
                    navigate('#/');
                  }}
                  onViewOrders={() => {
                    setLastOrder(null);
                    navigate('#/pedidos');
                  }}
                />
              ) : (
                <CartView
                  cart={cart}
                  business={cartBusiness}
                  user={user}
                  onGoToAccount={() => navigate('#/conta')}
                  onSetQty={handleSetQtyById}
                  onUpdatePrices={handleUpdateCartPrices}
                  onClearCart={() => setCart(EMPTY_CART)}
                  onOpenBusiness={(id) => navigate(`#/negocio/${id}`)}
                  onOrderPlaced={handleOrderPlaced}
                />
              )
            ) : null}

            {route.name === 'orders' ? <OrdersView orders={myOrders} user={user} businesses={businesses} /> : null}

            {route.name === 'merchant' ? (
              <MerchantView
                user={user}
                onGoToAccount={() => navigate('#/conta')}
                onSubmitted={() => {
                  void refreshDirectory();
                }}
              />
            ) : null}

            {route.name === 'panel' ? (
              <MerchantPanelView
                businesses={myBusinesses}
                onOpenBusiness={(id) => navigate(`#/negocio/${id}`)}
                onGoToRegister={() => navigate('#/comerciante')}
                onGoToAccount={() => navigate('#/conta')}
                needsLogin={!user}
                onBusinessChanged={() => void refreshDirectory()}
              />
            ) : null}

            {route.name === 'admin' ? (
              !user || user.role !== 'admin' ? (
                <div className="card">
                  <p style={{ margin: 0 }}>
                    Esta área é só do administrador. Entre com a conta de admin para continuar.
                  </p>
                  <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => navigate('#/conta')}>
                    Entrar com minha conta
                  </button>
                </div>
              ) : (
                <AdminView onOpenBusiness={(id) => navigate(`#/negocio/${id}`)} />
              )
            ) : null}

            {route.name === 'account' ? (
              <AuthView user={user} onUserChange={setUser} />
            ) : null}

            {route.name === 'privacy' ? <PrivacyView /> : null}

            {route.name === 'courier' ? (
              <CourierView user={user} onGoToAccount={() => navigate('#/conta')} onOpenCourierPanel={() => navigate('#/painel-entregador')} />
            ) : null}

            {route.name === 'courier-panel' ? (
              <CourierPanelView user={user} onGoToAccount={() => navigate('#/conta')} onGoToCourierSignup={() => navigate('#/entregador')} />
            ) : null}

            {route.name === 'help' ? (
              <HelpView user={user} onGoToAccount={() => navigate('#/conta')} />
            ) : null}

            {route.name === 'coupons' ? (
              <CouponsView user={user} businesses={businesses} onGoToAccount={() => navigate('#/conta')} />
            ) : null}
          </>
        )}
      </main>

      <footer className="footer">
        <p>
          Chico Aí · Francisco Dumont/MG · feito para a cidade
          <br />
          <a href="#/privacidade">Privacidade</a> · <a href="#/ajuda">Ajuda e suporte</a> · <a href="#/meus-cupons">Meus cupons</a>
          <br />
          <a href="#/comerciante">Cadastrar meu negócio</a> ·{' '}
          <a href="#/painel">Painel do comerciante</a> · <a href="#/admin">Admin</a>
          <br />
          <a href="#/entregador">Quero entregar (motoboy)</a> · <a href="#/painel-entregador">Painel do motoboy</a>
          <br />
          {businesses.length} comércios no ar
        </p>
      </footer>

      {toast ? (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}

      <nav className="bottom-nav" aria-label="Navegação principal">
        {navItems.map((item) => (
          <a
            key={item.hash}
            href={item.hash}
            aria-current={item.current ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate(item.hash);
            }}
          >
            <span className="nav-icon" aria-hidden="true">
              <item.icon className="icon" />
            </span>
            {item.label}
            {item.badge ? <span className="nav-badge" aria-label={`${item.badge} itens no carrinho}`}>{item.badge}</span> : null}
          </a>
        ))}
      </nav>
    </div>
  );
}

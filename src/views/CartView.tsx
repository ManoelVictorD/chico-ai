// Carrinho + checkout — o fluxo de pedido de ponta a ponta.
// 1) Revê os itens (preço exibido é o do catálogo; o total final é
//    recalculado no SERVIDOR a partir dos preços do banco + taxa de
//    entrega do comércio, quando houver entrega).
// 2) Escolhe entrega ou retirada (quando o comércio oferece os dois) e
//    pagamento: Pix (código copia-e-cola gerado na confirmação), cartão
//    online via Mercado Pago (redireciona para o checkout do MP) ou na
//    entrega (dinheiro/cartão).
// 3) Confirma → placeOrder → tela de confirmação (Pix) ou redirecionamento
//    ao Mercado Pago (cartão online).
// O pedido EXIGE conta (login): nome e endereço vêm do perfil do usuário
// (pré-preenchidos, editáveis no checkout).

import { useEffect, useState } from 'react';
import { repo } from '../api/directory';
import type { AuthUser } from '../api/auth';
import { cartSubtotalCentavos, type CartState } from '../lib/cart';
import { createMercadoPagoCheckout, mpCheckoutDisponivel, mpFeeCentavos } from '../lib/mercadopago';
import { formatCents } from '../lib/money';
import { PAYMENT_METHOD_LABELS, type Business, type Coupon, type Order, type PaymentMethod } from '../lib/types';
import { IconCart, IconMinus, IconPlus } from '../components/icons';
import { EmptyState, SectionTitle } from '../components/ui';

function valorCupom(c: Coupon): string {
  if (c.tipo === 'percentual' && c.valor_percentual !== null) return `${c.valor_percentual}% de desconto`;
  if (c.tipo === 'fixo' && c.valor_centavos !== null) return formatCents(c.valor_centavos);
  return 'Desconto';
}

export function CartView({
  cart,
  business,
  user,
  onGoToAccount,
  onSetQty,
  onUpdatePrices,
  onClearCart,
  onOpenBusiness,
  onOrderPlaced,
}: {
  cart: CartState;
  business: Business | null;
  user: AuthUser | null;
  onGoToAccount: () => void;
  onSetQty: (productId: string, qty: number) => void;
  /** Atualiza os preços dos itens do carrinho com os preços vigentes do servidor. */
  onUpdatePrices: (prices: Record<string, number>) => void;
  onClearCart: () => void;
  onOpenBusiness: (businessId: string) => void;
  onOrderPlaced: (order: Order, pixCopiaCola: string | null, mpError?: string | null) => void;
}) {
  const [nome, setNome] = useState(user?.nome ?? '');
  const [entrega, setEntrega] = useState(user?.endereco ?? '');
  const [observacao, setObservacao] = useState('');
  const [retirada, setRetirada] = useState(false);
  const [pagamento, setPagamento] = useState<PaymentMethod>('pix');
  const [cupom, setCupom] = useState('');
  const [cupomMsg, setCupomMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [cupomValidando, setCupomValidando] = useState(false);
  const [avisoPreco, setAvisoPreco] = useState<string | null>(null);
  const [precosValidados, setPrecosValidados] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pré-preenche nome e endereço do perfil (o usuário pode editar aqui).
  useEffect(() => {
    if (user?.nome) setNome((v) => v || user.nome!);
    if (user?.endereco) setEntrega((v) => v || user.endereco!);
  }, [user]);

  const subtotal = cartSubtotalCentavos(cart);
  const aceitaEntrega = business?.aceita_entrega ?? true;
  const aceitaRetirada = business?.aceita_retirada ?? true;
  const taxaEntrega = business && aceitaEntrega && !retirada ? business.taxa_entrega_centavos : 0;
  const totalEstimado = subtotal + taxaEntrega;
  const pedidoMinimo = business?.pedido_minimo_centavos ?? 0;

  // Meios de pagamento disponíveis para ESTE comércio:
  // - Pix só se o comércio cadastrou a chave;
  // - cartão online só se o comércio configurou o Mercado Pago (chave
  //   pública + taxa + access token no Vault + ativo);
  // - na entrega sempre (dinheiro/cartão).
  const metodosDisponiveis: PaymentMethod[] = [];
  if (business?.pix_chave) metodosDisponiveis.push('pix');
  metodosDisponiveis.push('dinheiro_entrega', 'cartao_entrega');
  if (business && mpCheckoutDisponivel(business)) metodosDisponiveis.push('cartao_online');
  const metodoValido = metodosDisponiveis.includes(pagamento) ? pagamento : metodosDisponiveis[0];
  const mpTaxa = business?.mp_taxa_percentual ?? null;
  const mpFee = mpTaxa !== null ? mpFeeCentavos(totalEstimado, mpTaxa) : 0;

  if (cart.items.length === 0 || !business) {
    return (
      <>
        <SectionTitle title="Seu carrinho" sub="Pedidos do comércio da cidade" />
        <div style={{ marginTop: 12 }}>
          <EmptyState
            icon={<IconCart className="icon" />}
            title="Carrinho vazio."
            text="Abra um comércio e toque em “Adicionar” nos produtos que quiser."
          />
        </div>
      </>
    );
  }

  // "Aplicar" confere o cupom nos cupons da conta (código, status,
  // validade e comércio) e mostra o desconto — o servidor valida tudo de
  // novo na confirmação; aqui é só a prévia honesta para o cliente.
  async function handleAplicarCupom() {
    const codigo = cupom.trim().toUpperCase();
    setCupomMsg(null);
    if (!codigo) {
      setCupomMsg({ ok: false, texto: 'Digite o código do cupom.' });
      return;
    }
    setCupomValidando(true);
    try {
      const lista = await repo().listMyCoupons();
      const achado = lista.find((c) => c.codigo.toUpperCase() === codigo);
      if (!achado) {
        setCupomMsg({ ok: false, texto: 'Cupom não encontrado na sua conta.' });
        return;
      }
      if (achado.status !== 'ativo') {
        setCupomMsg({
          ok: false,
          texto: `Este cupom está ${achado.status === 'usado' ? 'usado' : achado.status === 'expirado' ? 'expirado' : 'cancelado'} — não pode ser usado.`,
        });
        return;
      }
      if (achado.business_id && business && achado.business_id !== business.id) {
        setCupomMsg({ ok: false, texto: 'Este cupom só vale em outro comércio.' });
        return;
      }
      const hojeISO = new Date().toLocaleDateString('en-CA');
      if (achado.validade.slice(0, 10) < hojeISO) {
        setCupomMsg({ ok: false, texto: 'Este cupom expirou.' });
        return;
      }
      setCupomMsg({ ok: true, texto: `Cupom válido: ${valorCupom(achado)} — o desconto é aplicado pelo servidor ao confirmar o pedido.` });
    } catch {
      setCupomMsg({ ok: false, texto: 'Não foi possível conferir o cupom agora — o servidor valida de novo ao confirmar.' });
    } finally {
      setCupomValidando(false);
    }
  }

  // Mudar a quantidade invalida a revalidação de preços: o cliente
  // confirma de novo com os preços vigentes.
  function handleSetQty(productId: string, qty: number) {
    setPrecosValidados(false);
    setAvisoPreco(null);
    onSetQty(productId, qty);
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const b = business;
    if (!b) {
      setError('Comércio não encontrado. Volte ao início e tente de novo.');
      return;
    }
    if (!user) {
      setError('Entre com sua conta para fazer o pedido.');
      return;
    }
    if (pedidoMinimo > 0 && subtotal < pedidoMinimo) {
      setError(`O pedido mínimo deste comércio é ${formatCents(pedidoMinimo)}. Adicione mais itens.`);
      return;
    }
    if (metodoValido === 'pix' && !b.pix_chave) {
      setError('Este comércio ainda não cadastrou a chave Pix. Escolha pagamento na entrega ou chame no WhatsApp.');
      return;
    }
    if (!retirada && aceitaEntrega && !entrega.trim()) {
      setError('Informe o endereço de entrega (ou escolha retirada no local).');
      return;
    }
    // Revalidação de preços (1d): a promoção pode ter expirado entre ver o
    // catálogo e fechar o pedido. O SERVIDOR já usaria o preço normal — mas
    // o cliente precisa saber ANTES de pagar. Na primeira confirmação,
    // buscamos o preço vigente de cada item; se algum mudou, atualizamos o
    // carrinho, avisamos explicitamente e pedimos uma segunda confirmação.
    if (!precosValidados) {
      setSending(true);
      try {
        const vigentes = await Promise.all(cart.items.map((it) => repo().getPrecoVigente(it.product_id)));
        const mudancas: { nome: string; antes: number; agora: number }[] = [];
        const novosPrecos: Record<string, number> = {};
        cart.items.forEach((it, i) => {
          const vigente = vigentes[i];
          if (vigente && vigente.preco_centavos !== it.preco_centavos) {
            mudancas.push({ nome: it.nome, antes: it.preco_centavos, agora: vigente.preco_centavos });
            novosPrecos[it.product_id] = vigente.preco_centavos;
          }
        });
        setPrecosValidados(true);
        if (mudancas.length > 0) {
          onUpdatePrices(novosPrecos);
          setAvisoPreco(
            'O preço mudou desde que você montou o carrinho: ' +
              mudancas.map((m) => `${m.nome} foi de ${formatCents(m.antes)} para ${formatCents(m.agora)}`).join('; ') +
              '. A promoção acabou (ou o preço mudou) — o servidor cobra o preço normal. Confira o novo total abaixo e confirme de novo, se estiver de acordo.',
          );
          return;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível conferir os preços. Tente de novo.');
        return;
      } finally {
        setSending(false);
      }
    }
    setSending(true);
    try {
      const { order, pixCopiaCola } = await repo().placeOrder({
        businessId: b.id,
        items: cart.items,
        pagamento: metodoValido,
        nomeCliente: nome.trim() || user.nome || null,
        entrega: retirada ? 'Retirada no local' : entrega.trim() || null,
        observacao: observacao.trim() || null,
        retirada,
        cupomCodigo: cupom.trim() || null,
      });
      if (metodoValido === 'cartao_online') {
        // Cartão online: o pedido existe; agora abre o checkout do
        // Mercado Pago (o pagamento acontece lá, não no app).
        try {
          const { init_point } = await createMercadoPagoCheckout(order);
          window.location.href = init_point;
          return;
        } catch (mpErr) {
          // O pedido foi criado, mas o checkout não abriu: mostra a
          // confirmação com o aviso (o cliente paga por Pix ou na entrega,
          // combinando com o comércio) — sem criar pedido duplicado.
          onOrderPlaced(order, null, mpErr instanceof Error ? mpErr.message : 'Não foi possível abrir o pagamento com cartão.');
          return;
        }
      }
      onOrderPlaced(order, pixCopiaCola);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar o pedido. Tente de novo.');
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <SectionTitle title="Seu carrinho" sub={`${business.nome} — ${business.bairro ?? 'Francisco Dumont'}`} />
      <button type="button" className="back-link" onClick={() => onOpenBusiness(business.id)}>
        ← Voltar ao comércio
      </button>

      <div className="card" style={{ marginTop: 12 }}>
        {cart.items.map((item) => (
          <div key={item.product_id} className="cart-line">
            <div className="product-info">
              <strong>{item.nome}</strong>
              <span className="product-price">{formatCents(item.preco_centavos)} cada</span>
            </div>
            <div className="qty-stepper" role="group" aria-label={`Quantidade de ${item.nome}`}>
              <button
                type="button"
                className="qty-btn"
                onClick={() => handleSetQty(item.product_id, item.quantidade - 1)}
                aria-label={`Remover um ${item.nome}`}
              >
                <IconMinus className="icon" />
              </button>
              <span className="qty-num" aria-live="polite">{item.quantidade}</span>
              <button
                type="button"
                className="qty-btn"
                onClick={() => handleSetQty(item.product_id, item.quantidade + 1)}
                aria-label={`Adicionar mais um ${item.nome}`}
              >
                <IconPlus className="icon" />
              </button>
            </div>
            <strong className="cart-line-total">{formatCents(item.preco_centavos * item.quantidade)}</strong>
          </div>
        ))}
        <div className="cart-total cart-subtotal">
          <span>Subtotal</span>
          <strong>{formatCents(subtotal)}</strong>
        </div>
        {taxaEntrega > 0 ? (
          <div className="cart-total" style={{ borderTop: 'none', paddingTop: 0 }}>
            <span>Taxa de entrega</span>
            <strong>{formatCents(taxaEntrega)}</strong>
          </div>
        ) : null}
        <div className="cart-total">
          <span>Total</span>
          <strong>{formatCents(totalEstimado)}</strong>
        </div>
        <p className="meta" style={{ margin: '8px 0 0' }}>
          O total final é confirmado no servidor com os preços atuais do catálogo
          {taxaEntrega > 0 ? ' e a taxa de entrega do comércio' : ''}.
          {pedidoMinimo > 0 ? ` Pedido mínimo: ${formatCents(pedidoMinimo)}.` : ''}
          {business.tempo_preparo_min ? ` Preparo médio: ${business.tempo_preparo_min} min.` : ''}
        </p>
        <button type="button" className="btn btn-text btn-block" style={{ marginTop: 12 }} onClick={onClearCart}>
          Limpar carrinho
        </button>
      </div>

      {!user ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 className="subsection-title" style={{ marginBottom: 8 }}>Entre para pedir</h3>
          <p className="meta" style={{ margin: 0 }}>
            O pedido precisa de uma conta: é ela que identifica você para o
            comércio e guarda seus pedidos. Criar a conta é grátis e leva menos
            de um minuto — seu carrinho fica salvo aqui.
          </p>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToAccount}>
            Entrar ou criar minha conta
          </button>
        </div>
      ) : (
        <form className="form" onSubmit={handleConfirm} noValidate>
          {error ? <p className="form-error">{error}</p> : null}

          <label htmlFor="c-nome">Seu nome</label>
          <input
            id="c-nome"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Maria"
            autoComplete="name"
            maxLength={80}
          />

          {aceitaEntrega && aceitaRetirada ? (
            <fieldset className="pay-fieldset">
              <legend>Como vai receber?</legend>
              <label className="pay-option">
                <input type="radio" name="recebimento" checked={!retirada} onChange={() => setRetirada(false)} />
                <span>
                  <strong>Entrega</strong>
                  {taxaEntrega > 0 ? <span className="hint"> — taxa de {formatCents(taxaEntrega)}</span> : <span className="hint"> — sem taxa de entrega</span>}
                </span>
              </label>
              <label className="pay-option">
                <input type="radio" name="recebimento" checked={retirada} onChange={() => setRetirada(true)} />
                <span>
                  <strong>Retirada no local</strong>
                  <span className="hint"> — sem taxa de entrega</span>
                </span>
              </label>
            </fieldset>
          ) : null}

          {!retirada ? (
            <>
              <label htmlFor="c-entrega">
                Endereço de entrega
                <span className="hint">Já veio do seu perfil — confira antes de confirmar.</span>
              </label>
              <input
                id="c-entrega"
                value={entrega}
                onChange={(e) => setEntrega(e.target.value)}
                placeholder="Ex.: Entregar na Av. Odilon Loures, 100"
                maxLength={120}
              />
            </>
          ) : null}

          <label htmlFor="c-obs">Observação (opcional)</label>
          <textarea id="c-obs" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={200} />

          <label htmlFor="c-cupom">
            Cupom de desconto (opcional)
            <span className="hint">Se você tem um cupom (ex.: de uma reclamação resolvida), digite o código — o servidor valida e aplica o desconto.</span>
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="c-cupom"
              value={cupom}
              onChange={(e) => setCupom(e.target.value.toUpperCase().replace(/\s/g, ''))}
              placeholder="Ex.: CHICO-AB12CD34"
              autoComplete="off"
              maxLength={30}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn btn-gold"
              style={{ width: 'auto', minWidth: 110 }}
              disabled={cupomValidando}
              onClick={() => void handleAplicarCupom()}
            >
              {cupomValidando ? 'Conferindo…' : 'Aplicar'}
            </button>
          </div>
          {cupomMsg ? <p className={cupomMsg.ok ? 'form-ok' : 'form-error'} style={{ marginTop: 8 }}>{cupomMsg.texto}</p> : null}

          {avisoPreco ? (
            <div className="price-warning" style={{ marginTop: 12 }}>
              <p style={{ margin: 0 }}>
                <strong>Preço atualizado antes de confirmar</strong>
              </p>
              <p className="meta" style={{ margin: '6px 0 0' }}>{avisoPreco}</p>
            </div>
          ) : null}

          <fieldset className="pay-fieldset">
            <legend>Como vai pagar?</legend>
            {metodosDisponiveis.map((m) => (
              <label key={m} className="pay-option">
                <input
                  type="radio"
                  name="pagamento"
                  value={m}
                  checked={metodoValido === m}
                  onChange={() => setPagamento(m)}
                />
                <span>
                  <strong>{PAYMENT_METHOD_LABELS[m]}</strong>
                  {m === 'pix' ? (
                    <span className="hint"> — código copia-e-cola gerado na confirmação</span>
                  ) : null}
                  {m === 'dinheiro_entrega' || m === 'cartao_entrega' ? <span className="hint"> — sem taxa, pago ao receber</span> : null}
                  {m === 'cartao_online' && mpTaxa !== null ? (
                    <span className="hint">
                      {' '}— taxa do Mercado Pago: {mpTaxa.toLocaleString('pt-BR')}% ({formatCents(mpFee)}), descontada do que o comércio recebe; você paga o mesmo total.
                    </span>
                  ) : null}
                </span>
              </label>
            ))}
          </fieldset>
          {!business.pix_chave ? (
            <p className="meta" style={{ marginTop: 10 }}>
              Este comércio ainda não cadastrou a chave Pix — por isso o Pix não
              aparece. Pague na entrega ou por cartão online, se disponível.
            </p>
          ) : null}
          {business && !mpCheckoutDisponivel(business) ? (
            <p className="meta" style={{ marginTop: 10 }}>
              Cartão online indisponível neste comércio no momento — o comércio
              ainda não configurou o Mercado Pago. Use Pix ou pague na entrega.
            </p>
          ) : null}

          <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={sending}>
            {sending ? 'Enviando pedido…' : metodoValido === 'cartao_online' ? `Ir para o pagamento — ${formatCents(totalEstimado)}` : `Confirmar pedido — ${formatCents(totalEstimado)}`}
          </button>
          <p className="meta" style={{ marginTop: 10 }}>
            Ao confirmar, o pedido chega para o comércio. Pagamento por Pix usa a chave
            Pix do próprio comércio — o dinheiro vai direto para ele. No cartão
            online, o pagamento acontece na página do Mercado Pago.
          </p>
        </form>
      )}
    </>
  );
}

/** Tela de confirmação do pedido (após placeOrder). */
export function OrderConfirmationView({
  order,
  business,
  pixCopiaCola,
  mpError,
  onBackHome,
  onViewOrders,
}: {
  order: Order;
  business: Business | null;
  pixCopiaCola: string | null;
  /** O pedido foi criado, mas o checkout do Mercado Pago não abriu. */
  mpError?: string | null;
  onBackHome: () => void;
  onViewOrders: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copyPix() {
    if (!pixCopiaCola) return;
    try {
      await navigator.clipboard.writeText(pixCopiaCola);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      window.prompt('Copie o código Pix:', pixCopiaCola);
    }
  }

  return (
    <>
      <SectionTitle title="Pedido enviado!" sub={business ? `${business.nome} recebeu seu pedido.` : undefined} />
      <div className="form-ok" style={{ marginTop: 12 }}>
        <p style={{ margin: 0 }}>
          Pedido <strong>{order.id}</strong> · total <strong>{formatCents(order.total_centavos)}</strong> ·{' '}
          {PAYMENT_METHOD_LABELS[order.pagamento]}.
        </p>
        <p style={{ margin: '8px 0 0', fontWeight: 400 }}>
          O comércio confirma e prepara. Você acompanha o andamento em “Meus pedidos”.
        </p>
        <p style={{ margin: '8px 0 0', fontWeight: 400 }}>
          Quando o comércio enviar seu pedido, o código de retirada de 4 dígitos
          aparece no detalhe do pedido — mostre-o ao motoboy na hora de receber.
        </p>
      </div>

      {mpError ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 className="subsection-title" style={{ marginBottom: 8 }}>
            O pagamento com cartão não abriu
          </h3>
          <p className="meta" style={{ margin: '0 0 10px' }}>
            Seu pedido foi criado e o comércio já recebeu — só o pagamento pelo
            Mercado Pago não abriu ({mpError}). Você pode pagar por Pix (se o
            comércio tiver chave) ou na entrega: fale com o comércio no WhatsApp
            informando o número do pedido.
          </p>
        </div>
      ) : null}

      {pixCopiaCola ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 className="subsection-title" style={{ marginBottom: 8 }}>
            Pague com Pix
          </h3>
          <p className="meta" style={{ margin: '0 0 10px' }}>
            Copie o código abaixo e pague no app do seu banco. O valor é{' '}
            <strong>{formatCents(order.total_centavos)}</strong>.
          </p>
          <textarea
            readOnly
            value={pixCopiaCola}
            rows={4}
            aria-label="Código Pix copia-e-cola"
            style={{ width: '100%', fontSize: '0.85rem', wordBreak: 'break-all' }}
            onFocus={(e) => e.target.select()}
          />
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={copyPix}>
            {copied ? 'Código copiado!' : 'Copiar código Pix'}
          </button>
          <p className="meta" style={{ margin: '10px 0 0' }}>
            Depois de pagar, avise o comércio no WhatsApp com o comprovante.
          </p>
        </div>
      ) : null}

      <div className="btn-row" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-primary" onClick={onViewOrders}>
          Ver meus pedidos
        </button>
        <button type="button" className="btn btn-outline" onClick={onBackHome}>
          Voltar ao início
        </button>
      </div>
    </>
  );
}

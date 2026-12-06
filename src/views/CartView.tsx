// Carrinho + checkout — o fluxo de pedido de ponta a ponta.
// 1) Revê os itens (preço exibido é o do catálogo; o total final é
//    recalculado pelo repositório a partir dos preços do banco).
// 2) Escolhe pagamento: Pix (código copia-e-cola gerado na confirmação) ou
//    na entrega (dinheiro/cartão).
// 3) Confirma → placeOrder → tela de confirmação com o código Pix (se Pix).
// Sem conta, sem cadastro: só nome + onde entregar/retirar.

import { useState } from 'react';
import { repo } from '../api/directory';
import { cartSubtotalCentavos, type CartState } from '../lib/cart';
import { formatCents } from '../lib/money';
import { PAYMENT_METHOD_LABELS, type Business, type Order, type PaymentMethod } from '../lib/types';
import { IconMinus, IconPlus } from '../components/icons';
import { EmptyState, SectionTitle } from '../components/ui';

export function CartView({
  cart,
  business,
  onSetQty,
  onClearCart,
  onOpenBusiness,
  onOrderPlaced,
}: {
  cart: CartState;
  business: Business | null;
  onSetQty: (productId: string, qty: number) => void;
  onClearCart: () => void;
  onOpenBusiness: (businessId: string) => void;
  onOrderPlaced: (order: Order, pixCopiaCola: string | null) => void;
}) {
  const [nome, setNome] = useState('');
  const [entrega, setEntrega] = useState('');
  const [observacao, setObservacao] = useState('');
  const [pagamento, setPagamento] = useState<PaymentMethod>('pix');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subtotal = cartSubtotalCentavos(cart);

  if (cart.items.length === 0 || !business) {
    return (
      <>
        <SectionTitle title="Seu carrinho" sub="Pedidos do comércio da cidade" />
        <div style={{ marginTop: 12 }}>
          <EmptyState
            title="Carrinho vazio."
            text="Abra um comércio e toque em “Adicionar” nos produtos que quiser."
          />
        </div>
      </>
    );
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!business) {
      setError('Comércio não encontrado. Volte ao início e tente de novo.');
      return;
    }
    if (pagamento === 'pix' && !business.pix_chave) {
      setError('Este comércio ainda não cadastrou a chave Pix. Escolha pagamento na entrega ou chame no WhatsApp.');
      return;
    }
    setSending(true);
    try {
      const { order, pixCopiaCola } = await repo().placeOrder({
        businessId: business.id,
        items: cart.items,
        pagamento,
        nomeCliente: nome.trim() || null,
        entrega: entrega.trim() || null,
        observacao: observacao.trim() || null,
      });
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
                onClick={() => onSetQty(item.product_id, item.quantidade - 1)}
                aria-label={`Remover um ${item.nome}`}
              >
                <IconMinus className="icon" />
              </button>
              <span className="qty-num" aria-live="polite">{item.quantidade}</span>
              <button
                type="button"
                className="qty-btn"
                onClick={() => onSetQty(item.product_id, item.quantidade + 1)}
                aria-label={`Adicionar mais um ${item.nome}`}
              >
                <IconPlus className="icon" />
              </button>
            </div>
            <strong className="cart-line-total">{formatCents(item.preco_centavos * item.quantidade)}</strong>
          </div>
        ))}
        <div className="cart-total">
          <span>Total</span>
          <strong>{formatCents(subtotal)}</strong>
        </div>
        <p className="meta" style={{ margin: '8px 0 0' }}>
          O total final é confirmado pelo comércio com os preços atuais do catálogo.
        </p>
        <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 12 }} onClick={onClearCart}>
          Limpar carrinho
        </button>
      </div>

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

        <label htmlFor="c-entrega">
          Entrega ou retirada
          <span className="hint">Ex.: “Entregar na R. das Flores, 12” ou “Vou buscar”.</span>
        </label>
        <input
          id="c-entrega"
          value={entrega}
          onChange={(e) => setEntrega(e.target.value)}
          placeholder="Ex.: Entregar na Av. Odilon Loures, 100"
          maxLength={120}
        />

        <label htmlFor="c-obs">Observação (opcional)</label>
        <textarea id="c-obs" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={200} />

        <fieldset className="pay-fieldset">
          <legend>Como vai pagar?</legend>
          {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
            <label key={m} className="pay-option">
              <input
                type="radio"
                name="pagamento"
                value={m}
                checked={pagamento === m}
                onChange={() => setPagamento(m)}
              />
              <span>
                <strong>{PAYMENT_METHOD_LABELS[m]}</strong>
                {m === 'pix' ? (
                  <span className="hint"> — código copia-e-cola gerado na confirmação</span>
                ) : null}
                {m !== 'pix' ? <span className="hint"> — sem taxa, pago ao receber</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
        {pagamento === 'pix' && !business.pix_chave ? (
          <p className="form-error" style={{ marginTop: 10 }}>
            Este comércio ainda não cadastrou a chave Pix — escolha “Dinheiro na entrega”
            ou “Cartão na entrega”.
          </p>
        ) : null}

        <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={sending}>
          {sending ? 'Enviando pedido…' : `Confirmar pedido — ${formatCents(subtotal)}`}
        </button>
        <p className="meta" style={{ marginTop: 10 }}>
          Ao confirmar, o pedido chega para o comércio. Pagamento por Pix usa a chave
          Pix do próprio comércio — o dinheiro vai direto para ele.
        </p>
      </form>
    </>
  );
}

/** Tela de confirmação do pedido (após placeOrder). */
export function OrderConfirmationView({
  order,
  business,
  pixCopiaCola,
  onBackHome,
  onViewOrders,
}: {
  order: Order;
  business: Business | null;
  pixCopiaCola: string | null;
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
      </div>

      {pixCopiaCola ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 className="section-title" style={{ marginBottom: 8 }}>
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

// Catálogo do painel do comerciante: produtos, ofertas e promoções.
// Extraído de MerchantPanelView.tsx (monolito >800 linhas, A89/A107)
// sem mudar comportamento — mesmos componentes, mesmas props.

import { useState } from 'react';
import { repo } from '../../api/directory';
import { formatCents, parseReaisToCents } from '../../lib/money';
import { type Business, type Offer, type Product, type Promotion } from '../../lib/types';
import { offerSchema } from '../../api/validation';
import { EmptyState } from '../../components/ui';
import { IconTag } from '../../components/icons';

export function ProductEditor({
  business,
  products,
  onChanged,
}: {
  business: Business;
  products: Product[];
  onChanged: () => void;
}) {
  const [nome, setNome] = useState('');
  const [preco, setPreco] = useState('');
  const [descricao, setDescricao] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cents = parseReaisToCents(preco);
    if (cents === null) {
      setError('Informe o preço (ex.: 12,50).');
      return;
    }
    setSaving(true);
    try {
      await repo().addProduct(business.id, { nome, descricao, precoCentavos: cents });
      setNome('');
      setPreco('');
      setDescricao('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível adicionar o produto.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(p: Product) {
    try {
      await repo().updateProduct(p.id, { disponivel: !p.disponivel });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o produto.');
    }
  }

  async function handleDelete(p: Product) {
    if (!window.confirm(`Remover “${p.nome}” do catálogo?`)) return;
    try {
      await repo().deleteProduct(p.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover o produto.');
    }
  }

  return (
    <>
      <form className="form" onSubmit={handleAdd} noValidate style={{ marginTop: 12 }}>
        {error ? <p className="form-error">{error}</p> : null}
        <label htmlFor="p-nome">Nome do produto *</label>
        <input id="p-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Pão francês (kg)" maxLength={80} />
        <label htmlFor="p-preco">Preço (R$) *</label>
        <input id="p-preco" value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="Ex.: 12,50" inputMode="decimal" />
        <label htmlFor="p-desc">Descrição (opcional)</label>
        <input id="p-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Fresquinho, sai do forno às 5h" maxLength={200} />
        <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }} disabled={saving}>
          {saving ? 'Adicionando…' : 'Adicionar ao catálogo'}
        </button>
      </form>
      <div style={{ marginTop: 12 }}>
        {products.length === 0 ? (
          <EmptyState icon={<IconTag className="icon" />} title="Catálogo vazio." text="Adicione o primeiro produto acima — ele aparece na página do seu comércio." />
        ) : (
          products.map((p) => (
            <div key={p.id} className="card product-row">
              <div className="product-info">
                <strong>{p.nome}</strong>
                <span className="product-price">{formatCents(p.preco_centavos)}</span>
                <span className={`badge ${p.disponivel ? 'badge-success' : 'badge-closed'}`}>
                  {p.disponivel ? 'À venda' : 'Pausado'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-text" onClick={() => void handleToggle(p)}>
                  {p.disponivel ? 'Pausar' : 'Ativar'}
                </button>
                <button type="button" className="btn btn-danger" onClick={() => void handleDelete(p)}>
                  Remover
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

/** Entregadores do comércio (aba do painel): quem entrega por ele, com
 *  status e disponibilidade. O vínculo é feito assim: o motoboy se
 *  cadastra no app ("Quero entregar") — no pool, ou como próprio se for
 *  dono do comércio — e o ADMIN vincula um motoboy do pool ao comércio
 *  (só o admin muda o vínculo, por segurança). O comerciante NÃO cadastra
 *  o motoboy direto: o cadastro é do próprio motoboy, com a conta dele. */

export function OfferEditor({
  business,
  offers,
  onChanged,
}: {
  business: Business;
  offers: Offer[];
  onChanged: () => void;
}) {
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [validaAte, setValidaAte] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const result = offerSchema.safeParse({ titulo, descricao, valida_ate: validaAte });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Verifique os campos.');
      return;
    }
    setSaving(true);
    try {
      await repo().addOffer(business.id, result.data);
      setTitulo('');
      setDescricao('');
      setValidaAte('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível publicar a oferta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <form className="form" onSubmit={handleAdd} noValidate style={{ marginTop: 12 }}>
        {error ? <p className="form-error">{error}</p> : null}
        <label htmlFor="o-titulo">Título da oferta *</label>
        <input id="o-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Pão francês em dobro na sexta" maxLength={80} />
        <label htmlFor="o-desc">Descrição (opcional)</label>
        <input id="o-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Na compra de 1 kg, o 2º sai pela metade" maxLength={200} />
        <label htmlFor="o-ate">Válida até *</label>
        <input id="o-ate" type="date" value={validaAte} onChange={(e) => setValidaAte(e.target.value)} />
        <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }} disabled={saving}>
          {saving ? 'Publicando…' : 'Publicar oferta'}
        </button>
      </form>
      <div style={{ marginTop: 12 }}>
        {offers.length === 0 ? (
          <EmptyState icon={<IconTag className="icon" />} title="Nenhuma oferta ativa." text="Ofertas aparecem na página inicial e na página do seu comércio." />
        ) : (
          offers.map((o) => (
            <div key={o.id} className="card offer-card">
              <strong>{o.titulo}</strong>
              {o.descricao ? <p className="meta" style={{ margin: '4px 0 0' }}>{o.descricao}</p> : null}
              <p className="validade">
                Válida até {new Date(`${o.valida_ate}T12:00:00`).toLocaleDateString('pt-BR')}
              </p>
            </div>
          ))
        )}
      </div>
    </>
  );
}

/** Promoções do comércio (desconto % OU preço fixo, com início/fim e limite
 *  opcional). O preço promocional aparece no catálogo com o original
 *  riscado; quando a promoção expira, o servidor volta a cobrar o preço
 *  normal e o carrinho avisa o cliente antes de confirmar. */

export function PromotionEditor({
  business,
  products,
  promotions,
  onChanged,
}: {
  business: Business;
  products: Product[];
  promotions: Promotion[];
  onChanged: () => void;
}) {
  const [productId, setProductId] = useState('');
  const [tipo, setTipo] = useState<'percentual' | 'preco_fixo'>('percentual');
  const [desconto, setDesconto] = useState('');
  const [precoFixo, setPrecoFixo] = useState('');
  const [inicio, setInicio] = useState('');
  const [fim, setFim] = useState('');
  const [limite, setLimite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function parseReais(value: string): number | null {
    const v = value.trim();
    if (!v) return null;
    const n = Number(v.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const produto = products.find((p) => p.id === productId);
    if (!produto) {
      setError('Escolha o produto da promoção.');
      return;
    }
    const dataInicio = inicio ? new Date(inicio) : null;
    const dataFim = fim ? new Date(fim) : null;
    if (!dataInicio || Number.isNaN(dataInicio.getTime()) || !dataFim || Number.isNaN(dataFim.getTime())) {
      setError('Informe o início e o fim da promoção (data e hora).');
      return;
    }
    if (dataFim <= dataInicio) {
      setError('O fim da promoção precisa ser depois do início.');
      return;
    }
    let descontoPercentual: number | null = null;
    let precoPromocionalCentavos: number | null = null;
    if (tipo === 'percentual') {
      const pct = Number(desconto.replace(',', '.'));
      if (!Number.isFinite(pct) || pct < 1 || pct > 99) {
        setError('O desconto precisa ser de 1 a 99%.');
        return;
      }
      descontoPercentual = Math.round(pct);
    } else {
      precoPromocionalCentavos = parseReais(precoFixo);
      if (precoPromocionalCentavos === null || precoPromocionalCentavos <= 0) {
        setError('Informe o preço promocional (ex.: 9,90).');
        return;
      }
      if (precoPromocionalCentavos >= produto.preco_centavos) {
        setError('O preço promocional precisa ser menor que o preço normal.');
        return;
      }
    }
    const limiteNum = limite.trim() ? Number(limite) : null;
    if (limiteNum !== null && (!Number.isInteger(limiteNum) || limiteNum < 1)) {
      setError('O limite precisa ser um número inteiro a partir de 1 (ou deixe em branco).');
      return;
    }
    setSaving(true);
    try {
      await repo().addPromotion(business.id, {
        productId,
        tipo,
        descontoPercentual,
        precoPromocionalCentavos,
        dataInicio: dataInicio.toISOString(),
        dataFim: dataFim.toISOString(),
        limite: limiteNum,
      });
      setProductId('');
      setDesconto('');
      setPrecoFixo('');
      setInicio('');
      setFim('');
      setLimite('');
      setInfo('Promoção criada — o preço promocional já aparece no catálogo.');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar a promoção.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(p: Promotion) {
    try {
      await repo().setPromotionActive(p.id, !p.ativo);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível mudar a promoção.');
    }
  }

  async function handleDelete(p: Promotion) {
    if (!window.confirm('Remover esta promoção? O preço volta ao normal.')) return;
    try {
      await repo().deletePromotion(p.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a promoção.');
    }
  }

  const productName = (id: string) => products.find((p) => p.id === id)?.nome ?? id;
  const productPrice = (id: string) => products.find((p) => p.id === id)?.preco_centavos ?? null;

  return (
    <>
      <form className="form" onSubmit={handleAdd} noValidate style={{ marginTop: 12 }}>
        {error ? <p className="form-error">{error}</p> : null}
        {info ? <p className="form-ok">{info}</p> : null}
        <label htmlFor="pr-produto">Produto *</label>
        <select id="pr-produto" value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">Escolha o produto…</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome} — {formatCents(p.preco_centavos)}
            </option>
          ))}
        </select>
        <fieldset className="pay-fieldset">
          <legend>Tipo de desconto *</legend>
          <label className="pay-option">
            <input type="radio" name="pr-tipo" checked={tipo === 'percentual'} onChange={() => setTipo('percentual')} />
            <span>
              <strong>Desconto em %</strong>
            </span>
          </label>
          <label className="pay-option">
            <input type="radio" name="pr-tipo" checked={tipo === 'preco_fixo'} onChange={() => setTipo('preco_fixo')} />
            <span>
              <strong>Preço fixo promocional</strong>
            </span>
          </label>
        </fieldset>
        {tipo === 'percentual' ? (
          <>
            <label htmlFor="pr-desc">Desconto (%) *</label>
            <input id="pr-desc" value={desconto} onChange={(e) => setDesconto(e.target.value)} placeholder="Ex.: 20" inputMode="decimal" maxLength={5} />
          </>
        ) : (
          <>
            <label htmlFor="pr-preco">Preço promocional (R$) *</label>
            <input id="pr-preco" value={precoFixo} onChange={(e) => setPrecoFixo(e.target.value)} placeholder="Ex.: 9,90" inputMode="decimal" maxLength={10} />
          </>
        )}
        <label htmlFor="pr-inicio">Início *</label>
        <input id="pr-inicio" type="datetime-local" value={inicio} onChange={(e) => setInicio(e.target.value)} />
        <label htmlFor="pr-fim">Fim *</label>
        <input id="pr-fim" type="datetime-local" value={fim} onChange={(e) => setFim(e.target.value)} />
        <label htmlFor="pr-limite">Limite de unidades (opcional)</label>
        <input id="pr-limite" value={limite} onChange={(e) => setLimite(e.target.value)} placeholder="Em branco = sem limite" inputMode="numeric" maxLength={6} />
        <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }} disabled={saving}>
          {saving ? 'Criando…' : 'Criar promoção'}
        </button>
      </form>
      <div style={{ marginTop: 12 }}>
        {promotions.length === 0 ? (
          <EmptyState icon={<IconTag className="icon" />} title="Nenhuma promoção criada." text="Promoções baixam o preço do produto por tempo limitado — o cliente vê o preço riscado no catálogo." />
        ) : (
          promotions.map((p) => {
            const original = productPrice(p.product_id);
            const agora = new Date().toISOString();
            const vigente = p.ativo && p.data_inicio <= agora && p.data_fim > agora;
            return (
              <div key={p.id} className="card offer-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong>{productName(p.product_id)}</strong>
                  <span className={`badge ${vigente ? 'badge-success' : 'badge-closed'}`}>
                    {vigente ? 'Ativa agora' : p.ativo ? 'Agendada' : 'Pausada'}
                  </span>
                </div>
                <p style={{ margin: '6px 0 0' }}>
                  {p.tipo === 'percentual' && p.desconto_percentual !== null
                    ? `${p.desconto_percentual}% de desconto`
                    : p.preco_promocional_centavos !== null
                      ? `Preço promocional: ${formatCents(p.preco_promocional_centavos)}`
                      : 'Promoção'}
                  {original !== null ? (
                    <>
                      {' · preço normal: '}
                      <s>{formatCents(original)}</s>
                    </>
                  ) : null}
                </p>
                <p className="meta" style={{ margin: '4px 0 0' }}>
                  {new Date(p.data_inicio).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  {' até '}
                  {new Date(p.data_fim).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  {p.limite !== null ? ` · ${p.usados}/${p.limite} usados` : ` · ${p.usados} usados`}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button type="button" className="btn btn-text" onClick={() => void handleToggle(p)}>
                    {p.ativo ? 'Pausar' : 'Ativar'}
                  </button>
                  <button type="button" className="btn btn-danger" onClick={() => void handleDelete(p)}>
                    Remover
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );
}

/** Reclamações do comércio: o COMERCIANTE decide (regra do Manoel). Ele
 *  escolhe entre as opções pré-definidas da categoria; se não responder em
 *  2h, o app aplica a opção padrão. Quando a resolução é cupom, o cupom
 *  gerado aparece aqui. Quando é devolução com consentimento dos dois, o
 *  comerciante confirma aqui que executou o estorno — e o pedido vai para
 *  "Reembolsado" (015). */

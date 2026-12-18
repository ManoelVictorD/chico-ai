// Pagamentos do painel do comerciante (Pix/Mercado Pago/entrega).
// Extraído de MerchantPanelView.tsx (monolito >800 linhas, A89/A107)
// sem mudar comportamento — mesmos componentes, mesmas props.

import { useState } from 'react';
import { repo } from '../../api/directory';
import { type Business } from '../../lib/types';
import { merchantSettingsSchema } from '../../api/validation';
import { mpCheckoutDisponivel } from '../../lib/mercadopago';
import { SectionTitle } from '../../components/ui';

export function PaymentSettingsEditor({
  business,
  onSaved,
}: {
  business: Business;
  onSaved: () => void;
}) {
  const [pixChave, setPixChave] = useState(business.pix_chave ?? '');
  const [pixTipo, setPixTipo] = useState(business.pix_tipo ?? '');
  const [aceitaEntrega, setAceitaEntrega] = useState(business.aceita_entrega);
  const [aceitaRetirada, setAceitaRetirada] = useState(business.aceita_retirada);
  const [taxaEntrega, setTaxaEntrega] = useState(
    business.taxa_entrega_centavos > 0 ? (business.taxa_entrega_centavos / 100).toFixed(2).replace('.', ',') : '',
  );
  const [pedidoMinimo, setPedidoMinimo] = useState(
    business.pedido_minimo_centavos > 0 ? (business.pedido_minimo_centavos / 100).toFixed(2).replace('.', ',') : '',
  );
  const [tempoPreparo, setTempoPreparo] = useState(business.tempo_preparo_min ? String(business.tempo_preparo_min) : '');
  const [mpPublicKey, setMpPublicKey] = useState(business.mp_public_key ?? '');
  const [mpTaxa, setMpTaxa] = useState(business.mp_taxa_percentual !== null ? String(business.mp_taxa_percentual).replace('.', ',') : '');
  const [mpAtivo, setMpAtivo] = useState(business.mp_ativo);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function parseReais(value: string): number | null {
    const v = value.trim();
    if (!v) return 0;
    const n = Number(v.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const taxaEntregaCentavos = parseReais(taxaEntrega);
    const pedidoMinimoCentavos = parseReais(pedidoMinimo);
    if (taxaEntregaCentavos === null || pedidoMinimoCentavos === null) {
      setError('Confira os valores em R$ (ex.: 5,00).');
      return;
    }
    const result = merchantSettingsSchema.safeParse({
      pix_chave: pixChave,
      pix_tipo: pixTipo,
      aceita_entrega: aceitaEntrega,
      aceita_retirada: aceitaRetirada,
      taxa_entrega_centavos: taxaEntregaCentavos,
      pedido_minimo_centavos: pedidoMinimoCentavos,
      tempo_preparo_min: tempoPreparo.trim() ? Number(tempoPreparo) : null,
      mp_public_key: mpPublicKey,
      mp_taxa_percentual: mpTaxa.trim() ? Number(mpTaxa.replace(',', '.')) : null,
      mp_ativo: mpAtivo,
    });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Confira os dados.');
      return;
    }
    setSaving(true);
    try {
      await repo().updateBusiness(business.id, {
        pix_chave: result.data.pix_chave || null,
        pix_tipo: result.data.pix_tipo || null,
        aceita_entrega: result.data.aceita_entrega,
        aceita_retirada: result.data.aceita_retirada,
        taxa_entrega_centavos: result.data.taxa_entrega_centavos,
        pedido_minimo_centavos: result.data.pedido_minimo_centavos,
        tempo_preparo_min: result.data.tempo_preparo_min ?? null,
        mp_public_key: result.data.mp_public_key || null,
        mp_taxa_percentual: result.data.mp_taxa_percentual ?? null,
        mp_ativo: result.data.mp_ativo,
      });
      setInfo('Configurações salvas.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  }

  const mpDisponivel = mpCheckoutDisponivel({ ...business, mp_public_key: mpPublicKey || null, mp_taxa_percentual: mpTaxa.trim() ? Number(mpTaxa.replace(',', '.')) : null, mp_ativo: mpAtivo });

  return (
    <form className="form" onSubmit={handleSave} noValidate style={{ marginTop: 12 }}>
      {error ? <p className="form-error">{error}</p> : null}
      {info ? <p className="form-ok">{info}</p> : null}

      <SectionTitle title="Pix" sub="O cliente paga com o código Pix gerado na hora — sem custo para você." />
      <label htmlFor="s-pix">Chave Pix</label>
      <input id="s-pix" value={pixChave} onChange={(e) => setPixChave(e.target.value)} placeholder="CPF, CNPJ, telefone, e-mail ou aleatória" autoComplete="off" maxLength={120} />
      <label htmlFor="s-pix-tipo">Tipo da chave Pix</label>
      <select id="s-pix-tipo" value={pixTipo} onChange={(e) => setPixTipo(e.target.value)}>
        <option value="">Sem chave Pix</option>
        <option value="cpf">CPF</option>
        <option value="cnpj">CNPJ</option>
        <option value="telefone">Telefone</option>
        <option value="email">E-mail</option>
        <option value="aleatoria">Chave aleatória</option>
      </select>

      <SectionTitle title="Entrega e retirada" sub="Como o cliente recebe o pedido." />
      <div className="check-row">
        <label htmlFor="s-entrega">
          <input id="s-entrega" type="checkbox" checked={aceitaEntrega} onChange={(e) => setAceitaEntrega(e.target.checked)} />
          Entrego na casa do cliente
        </label>
        <label htmlFor="s-retirada">
          <input id="s-retirada" type="checkbox" checked={aceitaRetirada} onChange={(e) => setAceitaRetirada(e.target.checked)} />
          O cliente retira no local
        </label>
      </div>
      <label htmlFor="s-taxa-entrega">Taxa de entrega (R$)</label>
      <input id="s-taxa-entrega" value={taxaEntrega} onChange={(e) => setTaxaEntrega(e.target.value)} placeholder="Ex.: 5,00 (em branco = grátis)" inputMode="decimal" maxLength={10} />
      <label htmlFor="s-pedido-min">Pedido mínimo (R$)</label>
      <input id="s-pedido-min" value={pedidoMinimo} onChange={(e) => setPedidoMinimo(e.target.value)} placeholder="Ex.: 20,00 (em branco = sem mínimo)" inputMode="decimal" maxLength={10} />
      <label htmlFor="s-tempo">Tempo médio de preparo (minutos)</label>
      <input id="s-tempo" value={tempoPreparo} onChange={(e) => setTempoPreparo(e.target.value)} placeholder="Ex.: 30" inputMode="numeric" maxLength={4} />

      <SectionTitle title="Cartão online (Mercado Pago)" sub="Para receber por cartão no app. O pagamento acontece na página do Mercado Pago — o app nunca vê o cartão do cliente." />
      <label htmlFor="s-mp-key">
        Chave pública do Mercado Pago
        <span className="hint">É pública — o segredo fica guardado com o administrador. Pegue em: Mercado Pago → Seu negócio → Configurações → Credenciais.</span>
      </label>
      <input id="s-mp-key" value={mpPublicKey} onChange={(e) => setMpPublicKey(e.target.value)} placeholder="APP_USR-…" autoComplete="off" maxLength={120} />
      <label htmlFor="s-mp-taxa">
        Taxa do Mercado Pago (%)
        <span className="hint">A taxa da SUA conta — veja em “Seu negócio &gt; Custos” no Mercado Pago. A taxa é descontada do que você recebe; o cliente paga o mesmo total.</span>
      </label>
      <input id="s-mp-taxa" value={mpTaxa} onChange={(e) => setMpTaxa(e.target.value)} placeholder="Ex.: 4,98" inputMode="decimal" maxLength={6} />
      <div className="check-row">
        <label htmlFor="s-mp-ativo">
          <input id="s-mp-ativo" type="checkbox" checked={mpAtivo} onChange={(e) => setMpAtivo(e.target.checked)} />
          Aceitar cartão online (Mercado Pago)
        </label>
      </div>
      <p className="meta" style={{ marginTop: 8 }}>
        {business.mp_access_token_configurado
          ? 'Access token do Mercado Pago: configurado pelo administrador. '
          : 'Access token do Mercado Pago: ainda NÃO configurado — peça ao administrador para cadastrar o segredo no Vault do Supabase. '}
        {business.mp_webhook_secret_configurado
          ? 'Segredo do webhook: configurado — os pagamentos por cartão são confirmados automaticamente. '
          : 'Segredo do webhook: ainda NÃO configurado — os pagamentos por cartão NÃO serão confirmados automaticamente até o admin cadastrar o segredo no Vault. '}
        {mpDisponivel
          ? 'Cartão online pronto para receber.'
          : 'Cartão online indisponível até chave pública + taxa + access token estarem configurados.'}
      </p>

      <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={saving}>
        {saving ? 'Salvando…' : 'Salvar pagamentos e entrega'}
      </button>
    </form>
  );
}

// Cadastro de comerciante (iFood — cadastro de parceiro): nome do negócio,
// categoria (com "outro tipo" que cria a categoria), contato/WhatsApp,
// endereço, horários, chave Pix, descrição, foto. O cadastro EXIGE conta
// (login): o comércio fica vinculado ao usuário que cadastrou, para ele
// gerenciar depois no painel. CNPJ é OPCIONAL — sem ele, cadastra igual.
// Entrega e retirada, taxa de entrega, pedido mínimo e tempo de preparo
// seguem o padrão do iFood. Mercado Pago (cartão online) é opcional:
// chave pública + taxa da conta do comerciante.

import { useState } from 'react';
import { repo } from '../api/directory';
import { merchantRegistrationSchema } from '../api/validation';
import type { AuthUser } from '../api/auth';
import { adminWaLink } from '../lib/config';
import { CATEGORIES } from '../lib/types';
import { IconChat } from '../components/icons';
import { SectionTitle } from '../components/ui';

type FieldErrors = Record<string, string>;

/** "12,50" / "12.50" / "12" → centavos. Vazio → 0. */
function parseReaisToCentavos(value: string): number {
  const v = value.trim().replace(/\./g, '').replace(',', '.');
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

export function MerchantView({
  user,
  onGoToAccount,
  onSubmitted,
}: {
  user: AuthUser | null;
  onGoToAccount: () => void;
  onSubmitted: () => void;
}) {
  const [nome, setNome] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [categoriaSugerida, setCategoriaSugerida] = useState('');
  const [descricao, setDescricao] = useState('');
  const [endereco, setEndereco] = useState('');
  const [bairro, setBairro] = useState('Centro');
  const [telefone, setTelefone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [pixChave, setPixChave] = useState('');
  const [pixTipo, setPixTipo] = useState('');
  const [horarioTexto, setHorarioTexto] = useState('');
  const [nomeContato, setNomeContato] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [fotoUrl, setFotoUrl] = useState('');
  const [aceitaEntrega, setAceitaEntrega] = useState(true);
  const [aceitaRetirada, setAceitaRetirada] = useState(true);
  const [taxaEntrega, setTaxaEntrega] = useState('');
  const [pedidoMinimo, setPedidoMinimo] = useState('');
  const [tempoPreparo, setTempoPreparo] = useState('');
  const [mpPublicKey, setMpPublicKey] = useState('');
  const [mpTaxa, setMpTaxa] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    const result = merchantRegistrationSchema.safeParse({
      nome,
      categoria_id: categoriaId === '__outro__' ? 'outros' : categoriaId,
      categoria_sugerida: categoriaId === '__outro__' ? categoriaSugerida : '',
      descricao,
      endereco,
      bairro,
      telefone,
      whatsapp,
      pix_chave: pixChave,
      pix_tipo: pixTipo,
      horario_texto: horarioTexto,
      nome_contato: nomeContato,
      cnpj,
      foto_url: fotoUrl,
      aceita_entrega: aceitaEntrega,
      aceita_retirada: aceitaRetirada,
      taxa_entrega_centavos: parseReaisToCentavos(taxaEntrega),
      pedido_minimo_centavos: parseReaisToCentavos(pedidoMinimo),
      tempo_preparo_min: tempoPreparo.trim() ? Number(tempoPreparo) : null,
      mp_public_key: mpPublicKey,
      mp_taxa_percentual: mpTaxa.trim() ? Number(mpTaxa.replace(',', '.')) : null,
    });
    if (!result.success) {
      const fieldErrors: FieldErrors = {};
      for (const issue of result.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setSaving(true);
    try {
      await repo().submitMerchantRegistration(result.data);
      setDone(true);
      onSubmitted();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível enviar o cadastro. Tente de novo.');
    } finally {
      setSaving(false);
    }
  }

  // O cadastro de comerciante EXIGE conta: o comércio fica vinculado ao
  // usuário que cadastrou (iFood — o parceiro tem conta).
  if (!user) {
    return (
      <>
        <SectionTitle title="Cadastre seu negócio" sub="Primeiro, entre com sua conta — o comércio fica vinculado a ela." />
        <div className="card" style={{ marginTop: 12 }}>
          <p className="meta" style={{ margin: 0 }}>
            Para cadastrar seu negócio você precisa de uma conta no Chico Aí.
            Assim, só você gerencia seu comércio no painel depois da aprovação.
            Criar a conta é grátis e leva menos de um minuto.
          </p>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={onGoToAccount}>
            Entrar ou criar minha conta
          </button>
        </div>
      </>
    );
  }

  if (done) {
    return (
      <>
        <SectionTitle title="Cadastro enviado!" />
        <div className="form-ok" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>
            Seu negócio foi enviado para aprovação e aparece no app assim que o admin
            aprovar. Obrigado por fazer parte do Chico Aí!
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-block"
          style={{ marginTop: 12 }}
          onClick={() => {
            setDone(false);
            setNome('');
            setCategoriaId('');
            setCategoriaSugerida('');
            setDescricao('');
            setEndereco('');
            setTelefone('');
            setWhatsapp('');
            setPixChave('');
            setPixTipo('');
            setHorarioTexto('');
            setNomeContato('');
            setCnpj('');
            setFotoUrl('');
            setAceitaEntrega(true);
            setAceitaRetirada(true);
            setTaxaEntrega('');
            setPedidoMinimo('');
            setTempoPreparo('');
            setMpPublicKey('');
            setMpTaxa('');
          }}
        >
          Cadastrar outro negócio
        </button>
      </>
    );
  }

  return (
    <>
      <SectionTitle
        title="Cadastre seu negócio"
        sub="Sem CNPJ obrigatório — o app é para todo o comércio da cidade, formal ou não. Depois da aprovação você monta seu catálogo de produtos e recebe pedidos por Pix, cartão online ou na entrega."
      />

      <div className="install-banner" style={{ marginTop: 12 }}>
        <p>Prefere não preencher? Manda no WhatsApp.</p>
        <a
          className="btn btn-whatsapp"
          href={adminWaLink('Olá! Quero cadastrar meu negócio no Chico Aí. Nome do negócio: ')}
          target="_blank"
          rel="noopener noreferrer"
        >
          <IconChat className="icon" /> Cadastrar pelo WhatsApp
        </a>
        <p style={{ margin: '10px 0 0', fontWeight: 400, fontSize: '0.95rem' }}>
          Você manda nome, endereço, horário e foto — e o cadastro vai ao ar.
        </p>
      </div>

      <form className="form" onSubmit={handleSubmit} noValidate>
        {formError ? <p className="form-error">{formError}</p> : null}

        <label htmlFor="m-nome">
          Nome do negócio *
          <span className="hint">Como os clientes conhecem você.</span>
        </label>
        <input
          id="m-nome"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Ex.: Padaria São Miguel"
          autoComplete="organization"
        />
        {errors.nome ? <p className="field-error">{errors.nome}</p> : null}

        <label htmlFor="m-cat">Categoria *</label>
        <select id="m-cat" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
          <option value="">Escolha uma categoria</option>
          {CATEGORIES.filter((c) => c.id !== 'outros').map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
          <option value="__outro__">Outro tipo de negócio</option>
        </select>
        {errors.categoria_id ? <p className="field-error">{errors.categoria_id}</p> : null}

        {categoriaId === '__outro__' ? (
          <>
            <label htmlFor="m-cat-outro">
              Qual tipo de negócio? *
              <span className="hint">Ex.: “Açougue”, “Papelaria”, “Oficina”. O admin cria a categoria.</span>
            </label>
            <input
              id="m-cat-outro"
              value={categoriaSugerida}
              onChange={(e) => setCategoriaSugerida(e.target.value)}
              placeholder="Ex.: Açougue"
              maxLength={60}
            />
            {errors.categoria_sugerida ? <p className="field-error">{errors.categoria_sugerida}</p> : null}
          </>
        ) : null}

        <label htmlFor="m-desc">
          O que você vende? <span className="hint">Uma frase curta. Ex.: “Pães, bolos e lanches; abre às 5h.”</span>
        </label>
        <textarea id="m-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={200} />

        <label htmlFor="m-end">Endereço</label>
        <input
          id="m-end"
          value={endereco}
          onChange={(e) => setEndereco(e.target.value)}
          placeholder="Ex.: Av. Odilon Loures, 239"
          autoComplete="street-address"
        />

        <label htmlFor="m-bairro">Bairro</label>
        <select id="m-bairro" value={bairro} onChange={(e) => setBairro(e.target.value)}>
          <option value="Centro">Centro</option>
          <option value="Covancas">Covancas</option>
          <option value="">Outro / zona rural</option>
        </select>

        <label htmlFor="m-tel">
          Telefone <span className="hint">Para ligação. Ex.: (38) 3733-1180</span>
        </label>
        <input
          id="m-tel"
          value={telefone}
          onChange={(e) => setTelefone(e.target.value)}
          placeholder="(38) 3733-1180"
          inputMode="tel"
          autoComplete="tel"
        />
        {errors.telefone ? <p className="field-error">{errors.telefone}</p> : null}

        <label htmlFor="m-wa">
          WhatsApp <span className="hint">O canal principal — é por aqui que os clientes vão chamar você.</span>
        </label>
        <input
          id="m-wa"
          value={whatsapp}
          onChange={(e) => setWhatsapp(e.target.value)}
          placeholder="(38) 99875-0466"
          inputMode="tel"
          autoComplete="tel"
        />
        {errors.whatsapp ? <p className="field-error">{errors.whatsapp}</p> : null}

        <label htmlFor="m-cnpj">
          CNPJ (opcional)
          <span className="hint">Quem tem, informa; quem não tem, cadastra igual — o cadastro não exige CNPJ.</span>
        </label>
        <input
          id="m-cnpj"
          value={cnpj}
          onChange={(e) => setCnpj(e.target.value)}
          placeholder="00.000.000/0000-00"
          inputMode="numeric"
          autoComplete="off"
          maxLength={18}
        />
        {errors.cnpj ? <p className="field-error">{errors.cnpj}</p> : null}

        <label htmlFor="m-foto">
          Foto do negócio (link)
          <span className="hint">Link de uma foto do seu negócio (Instagram, Google Fotos…). Em breve, upload direto no app.</span>
        </label>
        <input
          id="m-foto"
          value={fotoUrl}
          onChange={(e) => setFotoUrl(e.target.value)}
          placeholder="https://…"
          inputMode="url"
          autoComplete="off"
          maxLength={500}
        />
        {errors.foto_url ? <p className="field-error">{errors.foto_url}</p> : null}

        <label htmlFor="m-pix">
          Chave Pix (para receber pedidos)
          <span className="hint">
            O cliente paga com o código Pix gerado na hora — sem custo para você.
            Pode deixar em branco (o pedido continua valendo na entrega).
          </span>
        </label>
        <input
          id="m-pix"
          value={pixChave}
          onChange={(e) => setPixChave(e.target.value)}
          placeholder="Ex.: seu CPF, CNPJ, telefone ou e-mail"
          inputMode="text"
          autoComplete="off"
        />
        {errors.pix_chave ? <p className="field-error">{errors.pix_chave}</p> : null}

        {pixChave.trim() ? (
          <>
            <label htmlFor="m-pix-tipo">Tipo da chave Pix *</label>
            <select id="m-pix-tipo" value={pixTipo} onChange={(e) => setPixTipo(e.target.value)}>
              <option value="">Escolha o tipo</option>
              <option value="cpf">CPF</option>
              <option value="cnpj">CNPJ</option>
              <option value="telefone">Telefone</option>
              <option value="email">E-mail</option>
              <option value="aleatoria">Chave aleatória</option>
            </select>
            {errors.pix_tipo ? <p className="field-error">{errors.pix_tipo}</p> : null}
          </>
        ) : null}

        <label htmlFor="m-hor">
          Horário de funcionamento
          <span className="hint">Ex.: “seg–sáb 08:00–19:00; dom 08:00–12:00”. Pode deixar em branco.</span>
        </label>
        <input id="m-hor" value={horarioTexto} onChange={(e) => setHorarioTexto(e.target.value)} placeholder="seg–sáb 08:00–19:00" />

        <label htmlFor="m-contato">Seu nome (quem está cadastrando)</label>
        <input
          id="m-contato"
          value={nomeContato}
          onChange={(e) => setNomeContato(e.target.value)}
          placeholder="Ex.: Malu"
          autoComplete="name"
        />

        <SectionTitle title="Entrega e retirada" sub="Como o cliente recebe o pedido." />
        <div className="check-row">
          <label htmlFor="m-entrega">
            <input id="m-entrega" type="checkbox" checked={aceitaEntrega} onChange={(e) => setAceitaEntrega(e.target.checked)} />
            Entrego na casa do cliente
          </label>
          <label htmlFor="m-retirada">
            <input id="m-retirada" type="checkbox" checked={aceitaRetirada} onChange={(e) => setAceitaRetirada(e.target.checked)} />
            O cliente retira no local
          </label>
        </div>
        {errors.aceita_retirada ? <p className="field-error">{errors.aceita_retirada}</p> : null}

        <label htmlFor="m-taxa-entrega">
          Taxa de entrega (R$)
          <span className="hint">Deixe em branco para grátis / a combinar.</span>
        </label>
        <input id="m-taxa-entrega" value={taxaEntrega} onChange={(e) => setTaxaEntrega(e.target.value)} placeholder="Ex.: 5,00" inputMode="decimal" maxLength={10} />

        <label htmlFor="m-pedido-min">
          Pedido mínimo (R$)
          <span className="hint">Deixe em branco para sem mínimo.</span>
        </label>
        <input id="m-pedido-min" value={pedidoMinimo} onChange={(e) => setPedidoMinimo(e.target.value)} placeholder="Ex.: 20,00" inputMode="decimal" maxLength={10} />

        <label htmlFor="m-tempo">
          Tempo médio de preparo (minutos)
          <span className="hint">Quanto tempo o pedido leva para ficar pronto. Pode deixar em branco.</span>
        </label>
        <input id="m-tempo" value={tempoPreparo} onChange={(e) => setTempoPreparo(e.target.value)} placeholder="Ex.: 30" inputMode="numeric" maxLength={4} />

        <SectionTitle title="Cartão online (Mercado Pago)" sub="Opcional — para receber por cartão no app. Sem isso, o cliente paga por Pix ou na entrega." />
        <label htmlFor="m-mp-key">
          Chave pública do Mercado Pago
          <span className="hint">É pública — o segredo fica guardado com o administrador. Pegue em: Mercado Pago → Seu negócio → Configurações → Credenciais.</span>
        </label>
        <input
          id="m-mp-key"
          value={mpPublicKey}
          onChange={(e) => setMpPublicKey(e.target.value)}
          placeholder="APP_USR-…"
          autoComplete="off"
          maxLength={120}
        />
        {errors.mp_public_key ? <p className="field-error">{errors.mp_public_key}</p> : null}

        <label htmlFor="m-mp-taxa">
          Taxa do Mercado Pago (%)
          <span className="hint">A taxa da SUA conta — veja em “Seu negócio &gt; Custos” no Mercado Pago. A taxa é descontada do que você recebe; o cliente paga o mesmo total. Tabela publicada (dez/2026): cartão à vista 4,98% na hora, 4,48% em 14 dias ou 2,95% em 30 dias.</span>
        </label>
        <input
          id="m-mp-taxa"
          value={mpTaxa}
          onChange={(e) => setMpTaxa(e.target.value)}
          placeholder="Ex.: 4,98"
          inputMode="decimal"
          maxLength={6}
        />
        {errors.mp_taxa_percentual ? <p className="field-error">{errors.mp_taxa_percentual}</p> : null}

        <button type="submit" className="btn btn-primary" style={{ marginTop: 20 }} disabled={saving}>
          {saving ? 'Enviando...' : 'Enviar cadastro para aprovação'}
        </button>
        <p className="meta" style={{ marginTop: 10 }}>
          Seu cadastro fica pendente até o admin aprovar. Nenhum dado pessoal seu é
          publicado — só o contato comercial do negócio.
        </p>
      </form>
    </>
  );
}

import { useState } from 'react';
import { repo } from '../api/directory';
import { merchantRegistrationSchema } from '../api/validation';
import { adminWaLink } from '../lib/config';
import { CATEGORIES } from '../lib/types';
import { IconChat } from '../components/icons';
import { SectionTitle } from '../components/ui';

type FieldErrors = Record<string, string>;

export function MerchantView({ onSubmitted }: { onSubmitted: () => void }) {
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
        sub="Sem CNPJ obrigatório — o app é para todo o comércio da cidade, formal ou não. Depois da aprovação você monta seu catálogo de produtos e recebe pedidos por Pix ou na entrega."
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

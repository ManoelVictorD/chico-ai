// Política de Privacidade — LGPD (Lei 13.709/2018). Texto curto, em linguagem
// em linguagem direta, como o app pede. Controlador: Manoel Victor Duarte (Chico Aí).
// Contato: WhatsApp +55 11 94132-1467 (admin do app).

import { SectionTitle } from '../components/ui';

export function PrivacyView() {
  return (
    <>
      <SectionTitle title="Privacidade" sub="Como o Chico Aí trata seus dados (LGPD)" />
      <div className="card" style={{ marginTop: 12 }}>
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>O que coletamos</h3>
        <p className="meta" style={{ margin: 0 }}>
          Quase nada. O app não pede cadastro para usar o diretório, ver ofertas ou
          pedir. Quando você faz um pedido, o comércio recebe só o que você digitou
          (nome, onde entregar e observação) para atender o pedido. Quando o
          comerciante se cadastra, publicamos só os dados comerciais do negócio
          (nome, endereço, telefone/WhatsApp, horário) — nenhum dado pessoal do
          comerciante é publicado.
        </p>
      </div>
      <div className="card">
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>Conta (opcional)</h3>
        <p className="meta" style={{ margin: 0 }}>
          Se você criar uma conta (para gerenciar um comércio ou sincronizar
          favoritos), guardamos só e-mail e nome. A senha fica criptografada no
          provedor de autenticação — ninguém no Chico Aí vê sua senha.
        </p>
      </div>
      <div className="card">
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>O que NÃO fazemos</h3>
        <p className="meta" style={{ margin: 0 }}>
          Não vendemos, não alugamos e não compartilhamos seus dados com terceiros.
          Não mostramos propaganda de fora. Não rastreamos você por outros sites.
          Favoritos e carrinho ficam no seu aparelho (e, com conta, na sua conta).
        </p>
      </div>
      <div className="card">
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>Seus direitos</h3>
        <p className="meta" style={{ margin: 0 }}>
          Você pode pedir a qualquer momento: ver seus dados, corrigir, exportar ou
          apagar sua conta e seus dados. É só falar com o admin no WhatsApp
          (+55 11 94132-1467). Respondemos em até 15 dias, como manda a LGPD.
        </p>
      </div>
      <div className="card">
        <h3 className="subsection-title" style={{ marginBottom: 8 }}>Segurança</h3>
        <p className="meta" style={{ margin: 0 }}>
          O banco de dados tem controle de acesso por linha (só o dono vê os próprios
          dados), tudo via HTTPS, e o código passa por auditoria automática de
          segurança a cada mudança. Nenhum segredo fica no código do app.
        </p>
      </div>
      <p className="meta" style={{ marginTop: 12 }}>
        Controlador: Manoel Victor Duarte — Chico Aí, Francisco Dumont/MG.
        Última atualização: 06/12/2026.
      </p>
    </>
  );
}

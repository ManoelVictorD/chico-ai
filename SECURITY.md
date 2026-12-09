# Política de Segurança — Chico Aí

## Como reportar uma vulnerabilidade

Encontrou algo? Fale direto com o admin no WhatsApp **+55 11 94132-1467**,
abra uma issue no repositório ou reporte pelo
[GitHub Security Advisories](https://github.com/ManoelVictorD/chico-ai/security/advisories/new).
**Não publique a falha antes de ela ser corrigida.** Respondemos em até 7 dias.

## O que protegemos

- Dados dos comércios (públicos por desenho) e dos moradores que pedem
  (nome, endereço de entrega — só o comércio vê).
- Contas (email + senha) e papéis (`morador` / `comerciante` / `admin`).
- Pedidos e comissões (o total é calculado no servidor, nunca no cliente).

## Camadas (resumo)

- RLS em **todas** as tabelas do Supabase; Auth com papéis por trigger
  e anti-escalação; `place_order` calcula o total no servidor.
- CSP + HSTS + X-Content-Type-Options + Referrer-Policy (headers no
  `netlify.toml`; meta CSP no `index.html` para o GitHub Pages).
- Segredos só em variáveis de ambiente; só a anon key no cliente.
- Audit logging por trigger (sem dado sensível em log).
- CI bloqueante: `npm audit --audit-level=high` + Gitleaks + Trivy.
- Detalhes e riscos aceitos: [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md).

## Versões suportadas

A versão no `main` é a suportada. Correções de segurança vão direto
para o `main` com prioridade máxima.


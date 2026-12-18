# Especialistas por disciplina — Chico Aí (A110/F93)

Camada adicional aos 9 auditores AUD-01–09 e à auditoria mecânica:
nenhum substitui o outro. Vereditos da elevação de 18/12/2026, cada
um com referência → decisão → evidência; departamento sem superfície
é N/A justificado, nunca pulado.

| ID | Departamento | Veredito | Referência → decisão → evidência |
|---|---|---|---|
| ESP-01 | Produto/requisitos | PASSA | Dor real da cidade pequena sem marketplace → cadastro aberto de comerciante com aprovação do admin, app nasce vazio sem dado inventado; evidência no README e nos fluxos por papel (morador/comerciante/motoboy/admin) |
| ESP-02 | Arquitetura de software | PASSA | PWA React/TS + Supabase (Auth/RLS/Edge Functions) com repositório tipado em camadas (diretório/pedidos/promoções/motoboys/cadastro) extraídas do monolito sem mudar contrato; `docs/architecture.md` |
| ESP-03 | UX/UI/design system | PASSA | Bandeira de Francisco Dumont + Material 3 adaptado → tokens semânticos e Nunito; baselines 1440/768/390 olhadas, `docs/DESIGN.md` |
| ESP-04 | Front-end | PASSA | React 18 + TS estrito, CSP restritiva, console zero, sem innerHTML dinâmico, arquivos ≤800 linhas após extração dos monolitos |
| ESP-05 | Back-end/API | PASSA | Edge Functions com JWT/HMAC/idempotência/rate limit, total calculado no servidor, RLS em todas as tabelas e gate estático no CI |
| ESP-06 | Dados/BI | PASSA | Métricas do admin e contadores com risco cosmético registrado no THREAT-MODEL; sem dataset versionado (catálogo é cadastro vivo do comerciante) |
| ESP-07 | Mobile | PASSA | PWA instalável mobile-first, navegação inferior, viewport-fit, gate visual celular 390×844 sem overflow |
| ESP-08 | Desktop | N/A | Sem app desktop empacotado: superfície inexistente (desktop usa o mesmo PWA responsivo, viewport 1440 no gate) |
| ESP-09 | IoT/embarcado | N/A | Sem firmware/hardware: superfície inexistente (GPS é o do celular do motoboy, só durante a entrega) |
| ESP-10 | Cloud/DevOps/SRE | PASSA | GitHub Actions com permissões mínimas, timeout em todos os jobs, Pages por workflow, backup diário com registro em branch dedicada, custo zero |
| ESP-11 | Segurança ofensiva | PASSA | Abuse cases atacados: total adulterado, RPC sem REVOKE, webhook falso, cupom cunhado, reembolso duplicado — mitigações e testes no THREAT-MODEL |
| ESP-12 | Segurança defensiva/AppSec | PASSA | CSP, canário A49, secret scanning + push protection, gitleaks, TruffleHog, CodeQL, Semgrep, Trivy, Socket, ZAP, security.txt |
| ESP-13 | Privacidade/LGPD/governança IA | PASSA | Dado pessoal mínimo do pedido, RLS por dono, log sem PII, segredos no Vault; sem IA própria (A59 N/A registrado) |
| ESP-14 | QA/testes todas camadas | PASSA | Unidade, componente/estados, fuzz fast-check, cobertura com threshold ratchet, mutação break 100%, axe, regressão visual, console zero — `docs/MATRIZ-TESTES.md` |
| ESP-15 | Performance | PASSA | Budget de bytes do dist medido +15% como ratchet que reprova no CI; meta de reduzir bundle registrada na matriz |
| ESP-16 | Acessibilidade | PASSA | axe 0 critical/serious nos 3 viewports, contraste AA corrigido na origem, estados com role=status e recuperação |
| ESP-17 | Código limpo/higiene | PASSA | ESLint + typecheck reais no CI, monolitos extraídos por responsabilidade, sem TODO órfão, pre-commit com gitleaks |
| ESP-18 | Documentação/DX | PASSA | README, THREAT-MODEL, INCIDENT-RESPONSE, MATRIZ-TESTES, DESIGN, AUDITORIA-ESPECIALIZADA e este arquivo em pt-BR |
| ESP-19 | Release/supply chain | PASSA | Lockfile, Dependabot, dependency review, Socket, Scorecard, SBOM CycloneDX, Actions por SHA + actions.lock verificado |
| ESP-20 | Observabilidade/incidente | PASSA | Uptime horário com issue de alerta, ZAP semanal, plano de incidente com cenários nomeados e restore documentado |
| ESP-21 | Dados/ML/IA | N/A | Sem modelo/ML/IA própria: superfície inexistente |

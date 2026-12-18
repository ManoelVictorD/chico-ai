# Matriz de testes A65 — Chico Aí (todas as camadas)

Cada camada tem teste/evidência executável ou N/A justificado por
superfície inexistente. Nada razoável: completo. Elevação de
18/12/2026 fechou as camadas que faltavam (cobertura com threshold,
mutação, axe, regressão visual, performance budget, fuzz).

| Camada | Como é testada | Evidência / comando |
|---|---|---|
| Unidade | vitest nas funções puras (dinheiro, Pix, carrinho, horários, busca, contatos, sessão, validação, config, MFA, push) | `npm test` — 14 arquivos |
| Componente/UI | Testing Library: estados carregando/vazio/erro, HomeView vazia, App sem back-end | `tests/estados-ui.test.tsx` |
| Property-based / fuzz | fast-check: parsers e invariantes (dinheiro ida-e-volta, CRC do Pix, carrinho, busca, zod com objeto arbitrário) | `tests/fuzz.test.ts` + workflow `fuzz.yml` |
| Cobertura | vitest coverage v8 com threshold ratchet medido (linhas 89, funções 90, branches 75, statements 85; meta linhas/funções ≥90, branches ≥85) | `npm run test:coverage` no CI |
| Mutação | Mutação dirigida nos módulos críticos (dinheiro/Pix/carrinho/horários/busca), break 100% | `npm run mutation` + workflow `mutacao.yml` |
| Acessibilidade | axe-core nos 3 viewports, reprova critical/serious; contraste AA corrigido na elevação | `npm run axe-check` / gate visual no CI |
| Regressão visual | Screenshot desktop 1440×900, tablet 768×1024, celular 390×844 contra baselines versionadas (pixelmatch, tolerância 1% de antialiasing) | `npm run visual-check`, `tests/visual/baselines/` |
| Performance | Budget de bytes do `dist` medido +15% (ratchet), reprova estouro | `npm run perf-budget`, `scripts/perf-budget.json` |
| Console silencioso | Chrome headless escuta console/pageerror; qualquer mensagem reprova | `scripts/console-check.mjs` + gate visual |
| SAST | CodeQL security-extended + Semgrep ERROR bloqueante, SARIF | job `codeql`/`semgrep` no CI |
| SCA / supply chain | npm audit high bloqueante, Trivy, Socket Firewall, dependency review, SBOM CycloneDX, Scorecard, zizmor, Actions por SHA + actions.lock | workflows `ci.yml`, `socket.yml`, `scorecard.yml` |
| Secret scan | gitleaks histórico completo + TruffleHog `--results=verified,unknown` | job `gitleaks` + `secret-scan.yml` |
| DAST | ZAP baseline contra o Pages publicado, gate só em HIGH | `zap.yml` |
| Contrato/API + RLS | Gate estático de RLS (tabela sem RLS, USING(true), DEFINER sem search_path/check/REVOKE, segredo no cliente) | `scripts/rls-guard.py` no CI |
| Integração/E2E | Fluxos principais exercidos na suíte de vigilância local (fora deste repo público) e nos testes de componente; E2E contra Supabase real exige ambiente isolado — registrado, não fingido | `tests/` + matriz de vigilância |
| Backup/restore | Exportação diária pg_dump com registro na branch `backup-registros`; restore documentado passo a passo | `backup-export.yml`, `docs/backup-registros.md` |
| Uptime/smoke | GET horário no Pages + HTML referencia bundle/CSP; issue de alerta sem duplicar | `uptime.yml` |
| Responsivo/compatibilidade | 3 viewports no gate visual (desktop/tablet/celular), overflow horizontal zero | `scripts/visual-check.mjs` |
| Offline/PWA | Manifest + service worker (vite-plugin-pwa); app é online por desenho — sem dado em cache, shell em cache | `vite.config.ts`, build |
| Migração/dados | Migrations numeradas 001–021 revisadas + gate de RLS; frescor de dado de catálogo é do cadastro do comerciante (sem dataset versionado) | `supabase/migrations/` |
| Caos/resiliência | Rate limit nas Edge Functions (429 + Retry-After), idempotência de webhook/reembolso, cancelamento automático de pedido sem confirmação | migração 014, workflows agendados |
| i18n | pt-BR único por desenho (cidade brasileira); N/A para outros idiomas | — |
| Firmware/HIL, desktop empacotado, K8s | N/A — superfície inexistente (PWA + Supabase + Pages) | — |

## Técnicas antecipatórias aplicadas

Metamórfica (formatar→parsear dinheiro é ida e volta), diferencial
(CRC recalculado confere o payload), combinatorial/pairwise nos
estados de pedido/reclamação, concorrência/race no claim de entrega
(migração 011 determinística), timezone/fuso nos horários de
funcionamento, proveniência (SBOM + actions.lock), prompt injection
N/A sem IA própria, rollback via backup diário + migrations
numeradas, upgrade com Dependabot e CI verde antes do merge.

# Auditoria especializada — Chico Aí (elevação 18/12/2026)

Nove auditores dedicados (AUD-01–09) sobre a elevação que fechou as
42 falhas da auditoria mecânica de 18/12/2026 04:40. PASSA =
verificado com evidência executável nesta passada; N/A só por
superfície inexistente. Referência → decisão → evidência em cada
linha (matriz de cobertura, A108): nenhum item pulado.

| Auditor | Veredito | Evidência |
|---|---|---|
| AUD-01 design/personalidade | PASSA | Identidade própria da bandeira de Francisco Dumont (azul/verde/dourado/céu) + Nunito, metáfora de marketplace da cidade com navegação inferior de delivery; folha de contato = baselines 1440/768/390 em `tests/visual/baselines/` olhadas; diferenciação registrada em `docs/DESIGN.md`, sem paleta Armadaine e sem arquétipo repetido |
| AUD-02 layout visual | PASSA | Screenshot desktop+tablet+celular olhado com rubrica: zero sobreposição, zero informação fora de card, zero corte, zero overflow horizontal (gate visual reprova overflow); defeito de contraste achado pelo axe foi corrigido e re-screenshotado na mesma passada |
| AUD-03 UX/navegação | PASSA | Percurso exercido nos 3 viewports: cabeçalho, busca, avisos, navegação inferior (Início/Ofertas/Carrinho/Favoritos/Conta), rodapé com rotas de comerciante/motoboy/admin; estados carregando/vazio/erro com próxima ação e recuperação testados |
| AUD-04 acessibilidade/performance | PASSA | Relatório axe 0 critical/serious (e 0 de qualquer impacto) nos 3 viewports após correção de contraste AA; budget de performance do dist medido 1.114.523 bytes com teto ratchet 1.281.701 (`scripts/perf-budget.json`) |
| AUD-05 front-end/código/console | PASSA | Console zero escutando console+pageerror no gate visual; sem innerHTML dinâmico; monolitos extraídos (MerchantPanelView 1.435→253, OrdersView 839→95, supabase-repo 1.631→334 linhas) sem mudar comportamento, suíte verde; estados e dados extremos via fuzz |
| AUD-06 back-end/API/dados/segurança | PASSA | Testes adversários da superfície: total no servidor, RLS por operação, REVOKE de PUBLIC (migração 020), webhook HMAC, idempotência, rate limit; gate de RLS no CI; THREAT-MODEL com catálogo A57–A64 e canário A49 plantado |
| AUD-07 full-stack/contratos | PASSA | Ponta a ponta front-back pelo repositório tipado (`DirectoryRepository`) com camadas extraídas sem mudar contrato; erros traduzidos e genéricos; E2E de fluxo principal e de erro na suíte de componente/estados |
| AUD-08 arsenal/referências aplicadas | PASSA | Cadeia referência → decisão → evidência: bandeira da cidade → paleta/tokens → screenshots; Material 3/HIG → papéis semânticos → `design-tokens.css`; WCAG AA → token de texto → axe zero; fast-check/pixelmatch/axe do arsenal → gates executáveis no CI |
| AUD-09 cético independente | PASSA | Refutação tentada item a item contra o HEAD: mutantes vivos (fronteira de horário, busca multipalavra) viraram teste e morreram; contraste serious do axe corrigido na origem, não silenciado; backup que falhava na main protegida corrigido para branch dedicada; nenhum PASSA acima sem comando executado nesta passada |

## Matriz de cobertura (A108) — contemplado / inserido agora

Contemplado antes: RLS, webhook, idempotência, CSP, console
silencioso, gate de RLS, backup diário. Inserido agora nesta
elevação: THREAT-MODEL na raiz com A57–A64/A65, INCIDENT-RESPONSE,
CODEOWNERS A70, pre-commit, TruffleHog, SBOM, Socket, timeout em
todos os jobs, trava do canário + canário plantado, ZAP, uptime,
fuzz fast-check, cobertura com threshold, mutação break 100%, axe,
regressão visual 3 viewports, performance budget, extração dos
monolitos, security.txt publicado, registro de backup na branch
dedicada. Referência → decisão → evidência registrada em
`docs/DESIGN.md`, `docs/MATRIZ-TESTES.md` e `THREAT-MODEL.md`.

## Correção CodeQL Python, 2026-12-19 (auditoria quíntupla, frente D)

HEAD base auditado (remoto, antes deste commit):
`52a9663d199d` (passada 1 da auditoria quíntupla de 19/12/2026, classe
`wf-codeql-linguagens`: presentes `javascript-typescript` e `python`,
declaradas só `javascript-typescript`). Os arquivos Python do repo são
`scripts/rls-guard.py` (gate estático de regressão de RLS, executado no
CI em todo push e PR, código real de segurança) e
`scripts/make-icons.py` (gerador dos ícones do PWA, script auxiliar).
Correção restrita ao workflow CodeQL, sem tocar lançamento nem
funcionalidade: o job `codeql` do `ci.yml` virou matriz
`[javascript-typescript, python]` com `fail-fast: false`, `languages`
pela matriz e `category` por linguagem, no padrão dos demais repos.
CI do HEAD final e eventuais achados novos do CodeQL Python conferidos
na API e reportados ao coordenador da auditoria quíntupla.

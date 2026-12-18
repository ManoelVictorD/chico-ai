# Design — Chico Aí

Identidade própria, nunca genérica e nunca paleta Armadaine: as cores
são as da **bandeira de Francisco Dumont/MG** (azul `#007bc1`, verde
`#00913c`, dourado `#f2b705`, céu `#0bc6f9`), amostradas da foto da
bandeira, com **Nunito Variable** empacotada (sem CDN). Tokens
semânticos em `src/design-tokens.css` (Material Design 3 adaptado à
marca + padrões de app de delivery); nenhum componente usa hexadecimal
direto.

## Referência → decisão → evidência (matriz de cobertura de design)

| Referência estudada | Decisão aplicada | Evidência |
|---|---|---|
| Bandeira de Francisco Dumont/MG | Paleta e nome do app nascem da cidade, não de template | `src/design-tokens.css`, cabeçalho azul com fio dourado nos screenshots |
| Apps de delivery (iFood e congêneres) | Navegação inferior fixa (Início/Ofertas/Carrinho/Favoritos/Conta), card de comércio, selo "Aberto agora" | `src/App.tsx`, `src/components/ui.tsx`, baselines visuais |
| Material Design 3 + iOS HIG | Papéis semânticos de cor, raios, elevação, alvo de toque, estado vazio com ícone em círculo | tokens `--color-*`, `--radius-*`, `--shadow-*`; `EmptyState` |
| WCAG 2.2 AA | Texto/links em tom AA da mesma família (`--color-primary-text #006da8`, ≥4,77:1) e subtítulo do cabeçalho em branco cheio (4,56:1) — correção do axe na elevação de 18/12/2026 | gate visual axe 0 critical/serious nos 3 viewports |

## QA visual (A94–A96)

- Screenshot nos 3 viewports (desktop 1440×900, tablet 768×1024,
  celular 390×844) contra baselines versionadas em
  `tests/visual/baselines/`, olhadas na elevação: zero sobreposição,
  zero corte, zero overflow horizontal, informação dentro dos cards.
- Estados carregando (spinner com `role=status`), vazio (próxima ação)
  e erro (recuperação com "Tentar de novo") testados em
  `tests/estados-ui.test.tsx`.
- Console silencioso provado por escuta de console/pageerror no gate
  visual e no `scripts/console-check.mjs`.

A tela do gate é a de configuração pendente (sem variáveis do
Supabase): determinística, sem rede — é a tela honesta do app sem
back-end, não uma maquete.

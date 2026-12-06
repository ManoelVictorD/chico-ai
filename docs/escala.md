# Escala — Chico Aí

> A cidade é pequena e os clientes não serão muitos (pelo menos não agora),
> mas a infraestrutura tem que aguentar quem chegar. O desenho é dentro dos
> limites do plano Free do Supabase — sem estourar.

## Demanda esperada (inicial)

- **Cidade:** Francisco Dumont/MG — ~7.000 habitantes (estimativa local;
  Censo 2022: 4.503).
- **Comércios:** poucos no início (dezenas, não centenas). O cadastro é
  aberto, mas a cidade é pequena — o crescimento é orgânico.
- **Clientes:** poucos no início (centenas de usuários ativos/mês, no máximo).
- **Pedidos:** dezenas por dia, no máximo, no início.

## Limites do Supabase Free (e a folga)

| Recurso | Limite Free | Demanda inicial | Folga |
|---|---|---|---|
| Banco (Postgres) | 500 MB | Poucos MB (tabelas pequenas; pedidos são linhas pequenas) | Enorme |
| Armazenamento (fotos) | 1 GB | Fotos de produtos/comércios (otimizadas) — dezenas de MB | Enorme |
| Egress (dados saindo) | 5 GB/mês (+ 5 GB em cache) | O app é leve (JSON pequeno); o PWA é servido pelo GitHub Pages | Enorme |
| Auth (MAU) | 50.000 usuários ativos/mês | Centenas, no máximo | Enorme |
| Edge Functions | 500.000 invocações/mês | Poucas centenas/mês (checkout + webhooks) | Enorme |
| Realtime (conexões simultâneas) | 200 | Dezenas de usuários online ao mesmo tempo, no máximo | Grande |
| Realtime (mensagens) | 2M/mês | Notificações + tracking — milhares/mês, no máximo | Enorme |
| Projetos ativos | 2 | 1 (chico-ai) | OK |

**Conclusão:** os limites do Free são SUFICIENTES para a escala inicial
(com folga grande). Nenhum limite é um gargalo real para a demanda inicial.

## Gargalos conhecidos do Free (registrados com honestidade)

1. **O projeto PAUSA após 7 dias de inatividade** (política do Supabase Free).
   Com uso diário, o projeto fica ativo. Se pausar, a reativação é manual
   (no painel). Mitigação: o uso diário (moradores + comerciantes) mantém o
   projeto ativo; um "keep-alive" (uma chamada periódica ao banco) pode ser
   adicionado depois, se necessário.
2. **PITR (Point-in-Time Recovery) não está no Free** (é Pro). O backup
   diário automático é a cobertura atual. O restore não foi testado (não há
   um teste de restore no Free sem um segundo projeto).
3. **200 conexões simultâneas de Realtime.** Para a escala inicial (dezenas
   de usuários online), é suficiente. Se a cidade inteira usasse o app ao
   mesmo tempo (o que não acontece), seria um gargalo — e aí o plano Pro
   (US$ 25/mês) seria o caminho.

## Quando subir de plano (sinal)

- Se o banco chegar perto de 500 MB, ou o MAU perto de 50.000/mês, ou as
  conexões Realtime perto de 200 simultâneas — aí o plano Pro (US$ 25/mês)
  faz sentido. Com a escala atual, não há motivo para pagar nada.

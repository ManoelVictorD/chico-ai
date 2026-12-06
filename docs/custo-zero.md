# Custo zero — Chico Aí

> Custo zero é uma regra do projeto: aqui NÃO se paga NADA. Cada API/serviço
> usado é GRATUITO, com o limite de uso registrado. Se uma funcionalidade só
> existir em versão paga, NÃO se implementa a versão paga — implementa-se a
> alternativa gratuita ou registra-se como pendente.

| Serviço / API | Uso | Custo | Limite (plano gratuito) |
|---|---|---|---|
| **Supabase (Free)** | Banco (Postgres + RLS), Auth, Storage, Realtime, Edge Functions, Vault | **R$ 0** | 500 MB de banco · 1 GB de armazenamento de arquivos · 5 GB de egress + 5 GB de egress em cache · 50.000 MAU (usuários ativos/mês) · 500.000 invocações de Edge Function/mês · 200 conexões simultâneas de Realtime · 2M de mensagens Realtime/mês · 2 projetos ativos. **O projeto PAUSA após 7 dias de inatividade** (reativação manual; com uso diário, fica ativo). |
| **GitHub Pages (Free)** | Hospedagem do PWA | **R$ 0** | 1 GB de armazenamento · 100 GB de banda/mês. (O app é leve — longe do limite.) |
| **GitHub Actions (Free)** | CI, deploy, migração do banco, cron de reclamações | **R$ 0** | 2.000 minutos/mês (conta gratuita). Os workflows do projeto usam poucos minutos. |
| **Mercado Pago (Checkout Pro + Assinaturas)** | Pagamento por cartão online (comerciante) + assinatura mensal (Armadaine) | **R$ 0 de mensalidade** | O MP não cobra mensalidade. Cobra uma TAXA por transação aprovada (descontada do que o comércio recebe — explícita no checkout; ex.: 4,98% na hora, 4,48% em 14 dias, 2,95% em 30 dias — tabela publicada dez/2026; a taxa que vale é a da conta do comerciante). O cliente paga o mesmo total. O Pix não tem taxa do MP (o Pix é direto ao comerciante). |
| **OpenStreetMap + Leaflet** | Mapa do rastreamento (entrega) | **R$ 0** | Sem chave de API, sem cobrança. Os tiles do OSM são gratuitos (uso justo). |
| **Nominatim** | Geocodificação (endereço → coordenadas) | **R$ 0** | 1 requisição/segundo (limite de uso da política do Nominatim). Respeitar o limite. |
| **Google (OAuth 2.0)** | Login com Google | **R$ 0** | O OAuth do Google é gratuito (sem cobrança por login). |
| **WhatsApp (wa.me / tel:)** | Comunicação cliente ↔ comerciante | **R$ 0** | São links (não é a API do WhatsApp Business — não há provedor pago). Usa o WhatsApp do usuário e do comerciante. |

## O que NÃO é usado (e por quê)

- **Google Maps:** pago (não usar — OpenStreetMap + Leaflet cobrem o mapa).
- **Provedor de SMS (Twilio etc.):** pago — por isso o 2FA por SMS foi
  removido do escopo (decisão do Manoel). O login usa e-mail/senha + Google.
- **FCM/APNs (push nativo):** gratuito em si, mas exige credencial de push
  (Firebase/Apple) e uma Edge Function de envio — é um passo à parte (não
  implementado agora; o in-app + o registro já funcionam).
- **WAF (Cloudflare):** o plano gratuito do Cloudflare existe, mas exige
  domínio próprio — o app é servido pelo `github.io` (sem domínio próprio).
  Registrar como pendência (quando houver domínio próprio).
- **PITR (Point-in-Time Recovery):** é Pro (pago) — não está no Free.
  O backup diário automático do Free é a cobertura atual.

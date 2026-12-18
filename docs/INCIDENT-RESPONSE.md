# Resposta a incidentes — Chico Aí (A26/A64)

Marketplace com dados de pessoas (nome, endereço de entrega, pedidos) e
pagamento via Pix/Mercado Pago. Nenhuma brecha é aceitável; este plano é
o roteiro quando algo der errado. Contato: victorduarterabelo@gmail.com
(também em `/.well-known/security.txt` e no `SECURITY.md`).

## Detecção (o que acende o alerta)

- Alertas do GitHub: Dependabot, secret scanning, code scanning
  (CodeQL/Semgrep/Scorecard) — conferidos na auditoria recorrente.
- Canário A49 disparou: alguém acessou a URL-tripwire do README/
  THREAT-MODEL — leitura dos arquivos fora do esperado.
- Workflow de uptime vermelho ou issue "Monitoramento: Chico Aí fora
  do ar"; ZAP semanal com finding HIGH.
- Workflow de backup vermelho (exportação diária falhou).
- Relato de usuário/comerciante (ajuda no app, WhatsApp do admin).

## Primeiros 30 minutos

1. **Conter**: se é segredo vazado, revogar/rotacionar na origem
   primeiro (Supabase, Mercado Pago, GitHub) — limpar o repo depois.
   Se é conta comprometida, trocar senha + revogar sessões
   (`sessoes_ativas`) e exigir MFA do admin.
2. **Preservar evidência**: anotar horário, run/URL do alerta, o que
   foi acessado; não apagar log nem histórico antes de registrar.
3. **Avaliar alcance**: quais tabelas/usuários/pedidos foram tocados
   (RLS limita o estrago: conferir `log_audit` e os logs das Edge
   Functions, sem dado pessoal em log de app).
4. **Comunicar**: se dado pessoal de morador/comerciante foi exposto,
   o Manoel decide a comunicação (LGPD/ANPD) com os fatos registrados
   — nunca esconder nem minimizar.

## Cenários nomeados

| Cenário | Resposta |
|---|---|
| Segredo no GitHub (token MP, service_role, senha do banco) | Rotacionar na origem, depois remover do HEAD e avaliar reescrita de histórico; gitleaks/TruffleHog/push protection são a detecção; o segredo antigo nunca volta a valer |
| Webhook falso / pagamento inventado | Conferir assinatura HMAC e o pagamento na API do MP (o status do body nunca é confiável); pedido só confirma com pagamento real aprovado |
| Cupom/pedido cunhado por abuso de RPC | Conferir REVOKE/GRANT das funções SECURITY DEFINER (migração 020) e o gate `scripts/rls-guard.py`; achado vira teste de regressão |
| Banco fora / dado corrompido | Restore do último backup diário (branch `backup-registros` tem o registro; procedimento em `docs/backup-registros.md`, RPO 24h, RTO ~1h) |
| Site fora do ar | Uptime detecta; verificar Pages/Actions e republicar pelo workflow de deploy |
| Dependência comprometida | Socket/dependency review/Trivy apontam; atualizar com lockfile regenerado e CI verde, sem merge automático |
| Canário A49 disparou | Revisar acessos ao repo, registrar a ocorrência com data/hora e tratar como leitura não autorizada até prova em contrário |

## Depois do incidente

- Registrar linha do tempo, causa raiz, alcance e correções neste
  arquivo (ou em ata datada) — sem dado pessoal.
- Todo achado confirmado vira teste automatizado ou trava de CI que
  falha se voltar (regressão nunca volta em silêncio).
- Tabletop trimestral e restore drill datados revisitam este plano
  (A64/A68); MTTD/MTTR registrados quando houver incidente real ou
  simulado.

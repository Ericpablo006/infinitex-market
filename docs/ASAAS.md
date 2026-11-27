# Integração com o Asaas

**Estado:** adaptador implementado e testado com a API **simulada** (85 testes). **Não foi exercitado contra o Asaas real** — falta sua chave de sandbox. Os contratos (URLs, headers, campos, eventos) foram conferidos na documentação oficial em docs.asaas.com. Rode `scripts/asaas-sandbox-check.mjs` e o checklist abaixo antes de qualquer cobrança real.

## Como funciona
- **Cobrança na conta da INFINITEX + split:** a cobrança é criada na conta principal (plataforma) e o Asaas repassa automaticamente a cada vendedor (`split[].walletId`, `fixedValue` = líquido do vendedor, `externalReference` = id do subpedido). O que sobra fica com a plataforma (comissão − tarifa do Asaas − cupons custeados pela plataforma). O split é calculado sobre o **valor líquido** (após tarifa).
- **Pix:** `billingType=PIX` + `GET /payments/{id}/pixQrCode` (copia e cola). Só `PAYMENT_RECEIVED` confirma o pedido: no Pix de conta PF o `CONFIRMED` pode ser temporário.
- **Cartão:** `billingType=CREDIT_CARD` **sem dados de cartão**; o comprador paga na **Fatura do Asaas** (`invoiceUrl`). O INFINITEX MARKET nunca vê o cartão. `PAYMENT_CONFIRMED` confirma o pedido.
- **Cliente:** criado uma vez por usuário (`POST /customers`, CPF/CNPJ do perfil ou da empresa compradora) e guardado em `provider_customers` (sem acesso pelo navegador).
- **Vendedores:** cada empresa cria uma **subconta** (`POST /accounts`) em `/vendedor/recebimentos`. O `walletId` é guardado; a **apiKey da subconta é descartada**. O status (`ACCOUNT_STATUS_GENERAL_APPROVAL_*`) chega por webhook da subconta. Só contas `approved` recebem split.
- **Webhook:** `POST /api/webhooks/payments`. Autenticação pelo header `asaas-access-token` = `ASAAS_WEBHOOK_TOKEN` (comparação em tempo constante). Como o Asaas **não assina** o corpo, o sistema: (1) é idempotente por `id` do evento, (2) **reconsulta o pagamento no Asaas** antes de confirmar (status RECEIVED/CONFIRMED, valor e `externalReference` precisam bater), (3) nunca confirma valor divergente.
- **Eventos tratados:** RECEIVED, CONFIRMED, REFUNDED, PARTIALLY_REFUNDED (vai para revisão manual), OVERDUE, DELETED, CREDIT_CARD_CAPTURE_REFUSED, CHARGEBACK_REQUESTED (abre disputa), SPLIT_DONE (marca o repasse como pago), SPLIT_CANCELLED / SPLIT_DIVERGENCE_BLOCK (revisão manual) e `ACCOUNT_STATUS_GENERAL_APPROVAL_*`. Os demais são registrados e ignorados. Responde 200 rapidamente; erro ao confirmar responde 500 para o Asaas reenviar (a fila é interrompida após 15 falhas consecutivas).
- **Expiração:** ao expirar/cancelar o pedido, a cobrança é removida no Asaas (`DELETE /payments/{id}`) pelo job de manutenção, evitando pagamento tardio. Se ainda assim chegar, o banco tenta reservar de novo o estoque ou abre chamado de reembolso.
- **Reembolso:** `/admin/financeiro` → `POST /payments/{id}/refund` (valor integral) e depois ajusta razão/pedido. O webhook `PAYMENT_REFUNDED` é idempotente com esse passo.
- **Limites:** 25.000 req/12 h, 50 GET simultâneos; `429` vira erro amigável.

## Configuração (checklist)
1. Conta Asaas **sandbox** (sandbox.asaas.com) → chave de API de sandbox.
2. **Habilitar Split** na conta principal: Integrações → Segurança → Habilitar Split (confirmação por SMS/Token App). Sem isso o Asaas retorna `invalid_action`.
3. Variáveis: `PAYMENTS_PROVIDER=asaas`, `ASAAS_ENV=sandbox`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` (32–255 caracteres, sem espaços, ≠ chave de API), `PAYMENTS_ALERT_EMAIL`, `NEXT_PUBLIC_SITE_URL` (URL pública HTTPS).
4. `node scripts/asaas-sandbox-check.mjs --webhook https://SEU-DOMINIO/api/webhooks/payments` (cria cliente, cobrança Pix de R$ 5, QR Code, consulta, exclusão e o webhook da conta principal).
5. Aplicar a migration `0014`. Em `/admin/configuracoes`, **ligue “exigir conta de recebimento”** somente depois que os vendedores de teste estiverem `approved`.
6. Fluxo de teste: vendedor cria subconta → (sandbox) aprova pelo painel Asaas → comprador paga Pix (simule o pagamento no painel do sandbox) → pedido “Pago” → `PAYMENT_SPLIT_DONE` → repasse “Pago”.
7. Cartão sandbox: use os cartões de teste da documentação do Asaas na Fatura.
8. **Produção:** nova chave, `ASAAS_ENV=production`, novo webhook (com token próprio), validação de vendedores reais e revisão do contrato com o Asaas (split e responsabilidade sobre os valores de terceiros).

## Limitações conhecidas (leia)
- **Retenção de repasse por disputa não se aplica** ao split do Asaas: ele liquida conforme as regras dele, independente do `release_at` do sistema. Para reter valores é preciso a **Conta Escrow** do Asaas (não implementada). Chargeback abre uma disputa no sistema, mas não segura dinheiro já repassado.
- **Tarifas do Asaas** ficam com a plataforma (saem da comissão). Defina comissões que cubram tarifa + cupons da plataforma; se o split exceder o líquido o Asaas bloqueia (`PAYMENT_SPLIT_DIVERGENCE_BLOCK` → revisão manual).
- **Reembolso parcial** não é automático (evento vai para revisão manual).
- **Assinaturas de vendedores** (planos) ainda **não** são cobradas pelo Asaas: a fatura é quitada manualmente pela equipe (o simulador existe só com `PAYMENTS_PROVIDER=sandbox`).
- Pix Automático, boleto e parcelamento no cartão não foram implementados.
- A dependência jurídica/regulatória do split (recebimento de valores de terceiros) segue a estrutura do próprio Asaas; confirme o enquadramento com o jurídico antes de operar.

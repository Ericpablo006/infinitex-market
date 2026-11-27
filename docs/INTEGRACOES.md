# Integrações — INFINITEX MARKET

Nenhuma integração externa está ativa. Todas dependem de credenciais/contratos do cliente.

| Integração | Situação | O que falta |
|---|---|---|
| **Supabase** (Auth/DB/Storage) | Código pronto | Criar projeto e aplicar migrations (README) |
| **Pagamentos com split** | **Asaas** escolhido: adaptador, split, subcontas, webhook com reconsulta, reembolso e cancelamento implementados e testados com API simulada (ver `docs/ASAAS.md`). **Não testado contra o Asaas real** (falta chave de sandbox). Simulador local continua disponível com `PAYMENTS_PROVIDER=sandbox` | Escolher provedor com marketplace/split e onboarding de vendedores (ex.: Pagar.me, Asaas, Mercado Pago, Stripe Connect Brasil), contratar, implementar adaptador `PaymentProvider`, rota de webhook com validação de assinatura, homologar. Até lá: `sandbox`. |
| **Frete/transportadoras** | Tabela `shipping_options` (opções cadastradas pelo vendedor) e `shipments` | APIs de cotação (Correios, Melhor Envio etc.). O sistema **não inventa** frete: sem opção cadastrada, o checkout recusa. |
| **CEP** | Apenas máscara/validação local | Integrar ViaCEP ou similar (opcional) |
| **IA (INFINITEX AGRO AI)** | `ai_interactions` pronta | Chave de API, camada de acesso restrita a dados autorizados, confirmação humana para ações críticas |
| **E-mail transacional** | Usa SMTP do Supabase Auth | SMTP próprio em produção |
| **Crédito rural INFINITEX RURAL** | Não implementado | Módulo futuro, separado do marketplace (sem tornar o marketplace instituição financeira) |

## Contrato esperado do provedor de pagamento (para o adaptador)
1. `createCharge(order, method)` → cria linha em `payments` (service_role) com `idempotency_key` determinística (`order:<id>:<method>`).
2. Webhook: validar assinatura → inserir em `payment_events` (unique provedor+evento) → `confirm_payment(payment_id)` / `refund_payment`.
3. Reconciliação periódica: comparar `payments` pendentes com o provedor.
4. Nunca confirmar pagamento com base no retorno do navegador.

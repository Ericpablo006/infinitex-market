# Preparação para o módulo de crédito rural (INFINITEX RURAL)

**Não implementado.** O marketplace não concede, intermedeia nem simula crédito e não se torna instituição financeira.

O que existe: apenas o contrato de extensão em `src/lib/ai/credit-hooks.ts` (`CreditProvider`, `CreditSignal`, `creditModuleEnabled() = false`).

Princípios para uma implementação futura:
1. **Operador separado:** módulo, dados e contratos da instituição financeira competente, fora do banco do marketplace.
2. **Consentimento específico** (nova `kind` em `consents`) por empresa, com finalidade, prazo e revogação.
3. **Sinais agregados e autorizados** (ex.: faturamento e volume de pedidos por período), nunca dados de clientes ou de outras empresas.
4. **Sem decisão automática:** a oferta é informativa; análise e contratação ocorrem na instituição.
5. **Parecer regulatório** (Banco Central/CMN, LGPD) antes de qualquer lançamento.

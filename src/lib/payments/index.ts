import { createSandboxProvider } from './sandbox';
import type { PaymentProvider } from './types';

/**
 * Seleciona o provedor pelo ambiente. Hoje SÓ existe o provedor de testes (sandbox).
 * Para um provedor real: implementar PaymentProvider em um novo arquivo, registrar aqui e homologar (docs/INTEGRACOES.md).
 * Valores desconhecidos de PAYMENTS_PROVIDER falham fechado — nunca caem silenciosamente em outro provedor.
 */
export function getProvider(): PaymentProvider {
  const name = process.env.PAYMENTS_PROVIDER ?? 'sandbox';
  if (name === 'sandbox') return createSandboxProvider(process.env.PAYMENTS_WEBHOOK_SECRET);
  throw new Error(`Provedor de pagamento "${name}" não implementado`);
}
export const webhookSecret = () => process.env.PAYMENTS_WEBHOOK_SECRET;

import { createSandboxProvider } from './sandbox';
import { createAsaasProvider } from './asaas';
import type { PaymentProvider } from './types';

/**
 * Seleciona o provedor pelo ambiente (fail-closed: valor desconhecido NUNCA cai em outro provedor).
 *  PAYMENTS_PROVIDER=sandbox (padrão) → simulador local, sem rede.
 *  PAYMENTS_PROVIDER=asaas → ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN e ASAAS_ENV=sandbox|production (padrão: sandbox).
 */
export function getProvider(): PaymentProvider {
  const name = process.env.PAYMENTS_PROVIDER ?? 'sandbox';
  if (name === 'sandbox') return createSandboxProvider(process.env.PAYMENTS_WEBHOOK_SECRET);
  if (name === 'asaas') {
    const apiKey = process.env.ASAAS_API_KEY; if (!apiKey) throw new Error('ASAAS_API_KEY não configurada');
    const env = process.env.ASAAS_ENV === 'production' ? 'production' : 'sandbox';
    return createAsaasProvider({ apiKey, env, webhookToken: process.env.ASAAS_WEBHOOK_TOKEN });
  }
  throw new Error(`Provedor de pagamento "${name}" não implementado`);
}
export const webhookSecret = () => process.env.PAYMENTS_WEBHOOK_SECRET;

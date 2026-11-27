// Camada de abstração de provedores de pagamento. O restante do sistema só conhece esta interface.
export type PaymentMethod = 'pix' | 'credit_card';

export type ChargeInput = { orderId: string; amountCents: number; method: PaymentMethod; idempotencyKey: string; expiresAt: Date; customer: { name: string; email: string } };
export type ChargeResult = { providerPaymentId: string; pix?: { copyPaste: string }; checkoutUrl?: string; expiresAt: Date };

export type WebhookEventType = 'payment.paid' | 'payment.failed' | 'payment.refunded' | 'payment.expired';
export type ParsedWebhook = { eventId: string; type: WebhookEventType; providerPaymentId: string; amountCents?: number; raw: unknown };
export type WebhookParse = { ok: true; event: ParsedWebhook } | { ok: false; reason: 'invalid_signature' | 'stale' | 'malformed' | 'not_configured' };

export interface PaymentProvider {
  readonly name: string;
  /** true = ambiente de testes: nenhum dinheiro real é movimentado */
  readonly sandbox: boolean;
  createCharge(input: ChargeInput): Promise<ChargeResult>;
  /** Valida a assinatura sobre o corpo BRUTO e extrai o evento. Nunca confiar em dados sem validar. */
  parseWebhook(rawBody: string, headers: { get(name: string): string | null }, now?: number): WebhookParse;
}

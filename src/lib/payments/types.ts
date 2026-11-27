// Camada de abstração de provedores de pagamento. O restante do sistema só conhece esta interface.
export type PaymentMethod = 'pix' | 'credit_card';

export type Split = { walletId: string; amountCents: number; reference: string };   // reference = id do subpedido
export type ChargeInput = {
  paymentId: string;            // id local do pagamento (vira externalReference no provedor)
  orderNumber: number | string; amountCents: number; method: PaymentMethod; dueDate: string; // YYYY-MM-DD (America/Sao_Paulo)
  customerId: string;           // id do cliente no provedor
  splits: Split[];
};
export type ChargeResult = { providerPaymentId: string; pix?: { copyPaste: string; expiresAt?: Date }; invoiceUrl?: string };
export type CustomerInput = { externalReference: string; name: string; email: string; document: string; phone?: string };
export type SellerAccountInput = { name: string; email: string; document: string; mobilePhone: string; incomeCents: number; postalCode: string; address: string; addressNumber: string; complement?: string; province: string; birthDate?: string; companyType?: 'MEI' | 'LIMITED' | 'INDIVIDUAL' | 'ASSOCIATION'; webhookUrl: string; alertEmail: string };

export type FetchedPayment = { status: string; valueCents: number; externalReference: string | null; billingType: string; splits: { externalReference: string | null; status: string }[] };

export type PaymentEventType = 'payment.paid' | 'payment.confirmed' | 'payment.failed' | 'payment.refunded' | 'payment.partially_refunded' | 'payment.expired'
  | 'payment.cancelled' | 'payment.chargeback' | 'payment.split_done' | 'payment.split_problem';
export type ParsedPaymentEvent = { kind: 'payment'; eventId: string; type: PaymentEventType; providerPaymentId: string; amountCents?: number; billingType?: string; raw: unknown };
export type ParsedAccountEvent = { kind: 'account'; eventId: string; providerAccountId: string; general: 'approved' | 'rejected' | 'pending' | 'awaiting' | null; raw: unknown };
export type ParsedWebhook = ParsedPaymentEvent | ParsedAccountEvent | { kind: 'ignored'; eventId: string; event: string; raw: unknown };
export type WebhookParse = { ok: true; event: ParsedWebhook } | { ok: false; reason: 'invalid_signature' | 'stale' | 'malformed' | 'not_configured' };
type Headers = { get(name: string): string | null };

export class ProviderError extends Error {
  constructor(public code: 'rate_limited' | 'auth' | 'rejected' | 'unavailable' | 'invalid', message: string, public status?: number) { super(message); }
}

export interface PaymentProvider {
  readonly name: string;
  /** ambiente de testes (nenhum dinheiro real) */
  readonly sandbox: boolean;
  /** true apenas no provedor local de simulação (habilita o botão “simular pagamento”) */
  readonly simulator: boolean;
  /** true = só cobra se TODOS os vendedores do pedido tiverem conta de recebimento (split) */
  readonly requiresSellerWallet: boolean;
  ensureCustomer?(input: CustomerInput): Promise<string>;
  createCharge(input: ChargeInput): Promise<ChargeResult>;
  cancelCharge?(providerPaymentId: string): Promise<void>;
  refund?(providerPaymentId: string, amountCents: number, reason: string): Promise<void>;
  fetchPayment?(providerPaymentId: string): Promise<FetchedPayment>;
  createSellerAccount?(input: SellerAccountInput): Promise<{ accountId: string; walletId: string }>;
  /** Valida a autenticidade e extrai o evento. Nunca confiar em dados sem validar. */
  parseWebhook(rawBody: string, headers: Headers, now?: number): WebhookParse;
}

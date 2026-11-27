import { timingSafeEqual } from 'node:crypto';
import { ProviderError, type ChargeInput, type ChargeResult, type CustomerInput, type FetchedPayment, type ParsedWebhook, type PaymentEventType, type PaymentProvider, type SellerAccountInput, type WebhookParse } from './types';

/**
 * Adaptador do Asaas (API v3). Contratos conferidos na documentação oficial (docs.asaas.com) em 2026-11:
 *  - Base: sandbox https://api-sandbox.asaas.com/v3 · produção https://api.asaas.com/v3
 *  - Autenticação: header `access_token`; `User-Agent` obrigatório.
 *  - Webhook: o `authToken` configurado chega no header `asaas-access-token` (NÃO há assinatura HMAC).
 *  - Split: sobre o `netValue`; `walletId` das subcontas; `externalReference` do split.
 * Não foi exercitado contra a API real neste repositório (sem credenciais): ver docs/ASAAS.md.
 */
const BASES = { sandbox: 'https://api-sandbox.asaas.com/v3', production: 'https://api.asaas.com/v3' } as const;
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type AsaasConfig = { apiKey: string; env: 'sandbox' | 'production'; webhookToken: string | undefined; fetchImpl?: FetchLike; userAgent?: string };

const reais = (cents: number) => Number((cents / 100).toFixed(2));
const cents = (v: unknown) => Math.round(Number(v) * 100);
const digits = (s: string) => s.replace(/\D/g, '');

const EVENT_MAP: Record<string, PaymentEventType> = {
  PAYMENT_RECEIVED: 'payment.paid', PAYMENT_CONFIRMED: 'payment.confirmed', PAYMENT_CREDIT_CARD_CAPTURE_REFUSED: 'payment.failed',
  PAYMENT_REFUNDED: 'payment.refunded', PAYMENT_PARTIALLY_REFUNDED: 'payment.partially_refunded', PAYMENT_OVERDUE: 'payment.expired', PAYMENT_DELETED: 'payment.cancelled',
  PAYMENT_CHARGEBACK_REQUESTED: 'payment.chargeback', PAYMENT_SPLIT_DONE: 'payment.split_done', PAYMENT_SPLIT_CANCELLED: 'payment.split_problem', PAYMENT_SPLIT_DIVERGENCE_BLOCK: 'payment.split_problem',
};
const ACCOUNT_MAP: Record<string, 'approved' | 'rejected' | 'pending' | 'awaiting'> = {
  ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED: 'approved', ACCOUNT_STATUS_GENERAL_APPROVAL_REJECTED: 'rejected', ACCOUNT_STATUS_GENERAL_APPROVAL_PENDING: 'pending', ACCOUNT_STATUS_GENERAL_APPROVAL_AWAITING_APPROVAL: 'awaiting',
};
export const ACCOUNT_WEBHOOK_EVENTS = Object.keys(ACCOUNT_MAP);

export function createAsaasProvider(cfg: AsaasConfig): PaymentProvider {
  const base = BASES[cfg.env]; const f = cfg.fetchImpl ?? fetch;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await f(base + path, { method, signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json', 'User-Agent': cfg.userAgent ?? 'INFINITEX-MARKET', access_token: cfg.apiKey }, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch { throw new ProviderError('unavailable', 'Provedor de pagamento indisponível'); }
    if (res.status === 401) throw new ProviderError('auth', 'Chave de API do provedor inválida', 401);
    if (res.status === 429) throw new ProviderError('rate_limited', 'Limite de requisições do provedor atingido', 429);
    if (res.status >= 500) throw new ProviderError('unavailable', 'Provedor de pagamento indisponível', res.status);
    const text = await res.text(); let j: any = {}; try { j = text ? JSON.parse(text) : {}; } catch { /* corpo não JSON */ }
    if (!res.ok) throw new ProviderError('rejected', (j?.errors?.[0]?.description as string) ?? `Requisição recusada pelo provedor (${res.status})`, res.status);
    return j as T;
  }

  return {
    name: 'asaas', sandbox: cfg.env === 'sandbox', simulator: false, requiresSellerWallet: true,

    async ensureCustomer(i: CustomerInput) {
      const r = await call<{ id: string }>('POST', '/customers', { name: i.name, cpfCnpj: digits(i.document), email: i.email, mobilePhone: i.phone ? digits(i.phone) : undefined, externalReference: i.externalReference, notificationDisabled: true });
      return r.id;
    },

    async createCharge(i: ChargeInput): Promise<ChargeResult> {
      const total = i.amountCents; const sum = i.splits.reduce((a, s) => a + s.amountCents, 0);
      if (i.splits.some((s) => s.amountCents <= 0 || !s.walletId)) throw new ProviderError('invalid', 'Split inválido');
      if (sum > total) throw new ProviderError('invalid', 'A soma dos repasses excede o valor da cobrança');
      // Idempotência: se uma tentativa anterior criou a cobrança (rede caiu na resposta), reutiliza em vez de duplicar
      const found = await call<{ data?: { id: string; invoiceUrl?: string; status?: string }[] }>('GET', `/payments?externalReference=${encodeURIComponent(i.paymentId)}&limit=1`);
      let pay = found.data?.[0] as { id: string; invoiceUrl?: string } | undefined;
      if (!pay) {
        pay = await call<{ id: string; invoiceUrl?: string }>('POST', '/payments', {
          customer: i.customerId, billingType: i.method === 'pix' ? 'PIX' : 'CREDIT_CARD', value: reais(total), dueDate: i.dueDate,
          externalReference: i.paymentId, description: `INFINITEX MARKET - Pedido ${i.orderNumber}`.slice(0, 500),
          split: i.splits.length ? i.splits.map((s) => ({ walletId: s.walletId, fixedValue: reais(s.amountCents), externalReference: s.reference, description: 'Repasse INFINITEX MARKET' })) : undefined,
        });
      }
      const out: ChargeResult = { providerPaymentId: pay.id, invoiceUrl: pay.invoiceUrl };
      if (i.method === 'pix') {
        const q = await call<{ payload: string; expirationDate?: string }>('GET', `/payments/${pay.id}/pixQrCode`);
        out.pix = { copyPaste: q.payload, expiresAt: q.expirationDate ? new Date(q.expirationDate.replace(' ', 'T') + (q.expirationDate.length <= 19 ? '-03:00' : '')) : undefined };
      }
      return out;
    },

    async cancelCharge(id) { await call('DELETE', `/payments/${encodeURIComponent(id)}`); },
    async refund(id, amount, reason) { await call('POST', `/payments/${encodeURIComponent(id)}/refund`, { value: reais(amount), description: reason.slice(0, 200) }); },

    async fetchPayment(id): Promise<FetchedPayment> {
      const p = await call<any>('GET', `/payments/${encodeURIComponent(id)}`);
      return { status: String(p.status), valueCents: cents(p.value), externalReference: p.externalReference ?? null, billingType: String(p.billingType), splits: (p.split ?? []).map((s: any) => ({ externalReference: s.externalReference ?? null, status: String(s.status) })) };
    },

    async createSellerAccount(a: SellerAccountInput) {
      const r = await call<{ id: string; walletId: string }>('POST', '/accounts', {
        name: a.name, email: a.email, cpfCnpj: digits(a.document), mobilePhone: digits(a.mobilePhone), incomeValue: reais(a.incomeCents),
        address: a.address, addressNumber: a.addressNumber, complement: a.complement, province: a.province, postalCode: digits(a.postalCode),
        birthDate: a.birthDate, companyType: a.companyType,
        webhooks: [{ name: 'INFINITEX MARKET - situação da conta', url: a.webhookUrl, email: a.alertEmail, enabled: true, interrupted: false, authToken: cfg.webhookToken, events: ACCOUNT_WEBHOOK_EVENTS, sendType: 'SEQUENTIALLY', apiVersion: 3 }],
      });
      // A resposta também traz a apiKey da subconta: propositalmente descartada (nunca armazenada nem registrada).
      return { accountId: r.id, walletId: r.walletId };
    },

    parseWebhook(rawBody, headers): WebhookParse {
      const want = cfg.webhookToken; if (!want) return { ok: false, reason: 'not_configured' };
      const got = headers.get('asaas-access-token') ?? '';
      const a = Buffer.from(got), b = Buffer.from(want);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'invalid_signature' };
      let j: any; try { j = JSON.parse(rawBody); } catch { return { ok: false, reason: 'malformed' }; }
      if (typeof j?.id !== 'string' || typeof j?.event !== 'string') return { ok: false, reason: 'malformed' };
      const ev = j.event as string;
      if (ev in ACCOUNT_MAP) {
        const acc = j.account?.id; if (typeof acc !== 'string') return { ok: false, reason: 'malformed' };
        return { ok: true, event: { kind: 'account', eventId: j.id, providerAccountId: acc, general: ACCOUNT_MAP[ev], raw: j } };
      }
      const type = EVENT_MAP[ev];
      if (!type) return { ok: true, event: { kind: 'ignored', eventId: j.id, event: ev, raw: j } satisfies ParsedWebhook };
      const pid = j.payment?.id; if (typeof pid !== 'string') return { ok: false, reason: 'malformed' };
      return { ok: true, event: { kind: 'payment', eventId: j.id, type, providerPaymentId: pid, amountCents: j.payment?.value !== undefined ? cents(j.payment.value) : undefined, billingType: j.payment?.billingType, raw: j } };
    },
  };
}

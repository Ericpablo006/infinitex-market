import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { ChargeInput, ChargeResult, PaymentProvider, WebhookParse, WebhookEventType } from './types';

const TOLERANCE_S = 300;
const TYPES = new Set<WebhookEventType>(['payment.paid', 'payment.failed', 'payment.refunded', 'payment.expired']);

/** Assinatura no formato "t=<unix>,v1=<hmac-sha256 hex de `${t}.${corpo}`>" (mesmo desenho usado por provedores reais). */
export function signPayload(secret: string, body: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}

export function createSandboxProvider(secret: string | undefined): PaymentProvider {
  return {
    name: 'sandbox', sandbox: true,
    async createCharge(i: ChargeInput): Promise<ChargeResult> {
      const id = `sbx_${randomUUID()}`;
      return { providerPaymentId: id, expiresAt: i.expiresAt, pix: i.method === 'pix' ? { copyPaste: `SANDBOX-NAO-PAGAVEL-${id}` } : undefined };
    },
    parseWebhook(rawBody, headers, now = Date.now()): WebhookParse {
      if (!secret) return { ok: false, reason: 'not_configured' };
      const sig = headers.get('x-signature') ?? '';
      const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(sig);
      if (!m) return { ok: false, reason: 'invalid_signature' };
      const expected = createHmac('sha256', secret).update(`${m[1]}.${rawBody}`).digest();
      const given = Buffer.from(m[2], 'hex');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: 'invalid_signature' };
      if (Math.abs(now / 1000 - Number(m[1])) > TOLERANCE_S) return { ok: false, reason: 'stale' };   // anti-replay
      let j: any;
      try { j = JSON.parse(rawBody); } catch { return { ok: false, reason: 'malformed' }; }
      if (typeof j?.id !== 'string' || typeof j?.payment_id !== 'string' || !TYPES.has(j?.type)) return { ok: false, reason: 'malformed' };
      const amt = j.amount_cents;
      return { ok: true, event: { eventId: j.id, type: j.type, providerPaymentId: j.payment_id, amountCents: Number.isInteger(amt) ? amt : undefined, raw: j } };
    },
  };
}

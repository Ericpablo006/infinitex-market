import { describe, expect, it } from 'vitest';
import { createSandboxProvider, signPayload } from '@/lib/payments/sandbox';
import { planWebhook } from '@/lib/payments/webhook';

const SECRET = 'segredo-de-teste-123';
const prov = createSandboxProvider(SECRET);
const h = (v: string | null) => ({ get: (n: string) => (n === 'x-signature' ? v : null) });
const body = JSON.stringify({ id: 'evt_1', type: 'payment.paid', payment_id: 'sbx_1', amount_cents: 61000 });
const now = 1_800_000_000_000;

describe('webhook: assinatura', () => {
  it('aceita assinatura válida e extrai o evento', () => {
    const r = prov.parseWebhook(body, h(signPayload(SECRET, body, now / 1000)), now);
    expect(r.ok).toBe(true); if (r.ok) { expect(r.event.eventId).toBe('evt_1'); expect(r.event.amountCents).toBe(61000); }
  });
  it('rejeita corpo adulterado', () => expect(prov.parseWebhook(body.replace('61000', '1'), h(signPayload(SECRET, body, now / 1000)), now)).toEqual({ ok: false, reason: 'invalid_signature' }));
  it('rejeita segredo errado e cabeçalho ausente/mal formado', () => {
    expect(prov.parseWebhook(body, h(signPayload('outro', body, now / 1000)), now).ok).toBe(false);
    expect(prov.parseWebhook(body, h(null), now).ok).toBe(false);
    expect(prov.parseWebhook(body, h('t=1,v1=zz'), now).ok).toBe(false);
  });
  it('rejeita replay antigo (> 5 min) e aceita dentro da tolerância', () => {
    expect(prov.parseWebhook(body, h(signPayload(SECRET, body, now / 1000 - 400)), now)).toEqual({ ok: false, reason: 'stale' });
    expect(prov.parseWebhook(body, h(signPayload(SECRET, body, now / 1000 - 200)), now).ok).toBe(true);
  });
  it('sem segredo configurado nada é aceito (falha fechado)', () => expect(createSandboxProvider(undefined).parseWebhook(body, h(signPayload(SECRET, body, now / 1000)), now)).toEqual({ ok: false, reason: 'not_configured' }));
  it('payload assinado porém malformado é rejeitado', () => {
    const bad = '{"id":1}'; expect(prov.parseWebhook(bad, h(signPayload(SECRET, bad, now / 1000)), now)).toEqual({ ok: false, reason: 'malformed' });
    const unk = JSON.stringify({ id: 'e', type: 'payment.hacked', payment_id: 'p' }); expect(prov.parseWebhook(unk, h(signPayload(SECRET, unk, now / 1000)), now).ok).toBe(false);
  });
});

describe('webhook: decisão', () => {
  const ev = (type: any, amountCents?: number) => ({ eventId: 'e', type, providerPaymentId: 'p', amountCents, raw: {} });
  const pay = (status: string) => ({ id: 'x', status, amount_cents: 61000, order_id: 'o' });
  it('confirma pagamento pendente com valor igual', () => expect(planWebhook(ev('payment.paid', 61000), pay('pending'))).toBe('confirm'));
  it('NUNCA confirma valor divergente', () => expect(planWebhook(ev('payment.paid', 100), pay('pending'))).toBe('amount_mismatch'));
  it('reentrega de pago é ignorada', () => expect(planWebhook(ev('payment.paid', 61000), pay('paid'))).toBe('ignore'));
  it('pagamento desconhecido é registrado, não aplicado', () => expect(planWebhook(ev('payment.paid', 1), null)).toBe('unknown_payment'));
  it('estorno só vale para pagamento pago; falha/expiração só para pendente', () => {
    expect(planWebhook(ev('payment.refunded'), pay('paid'))).toBe('refund'); expect(planWebhook(ev('payment.refunded'), pay('pending'))).toBe('ignore');
    expect(planWebhook(ev('payment.failed'), pay('pending'))).toBe('mark_failed'); expect(planWebhook(ev('payment.failed'), pay('paid'))).toBe('ignore');
    expect(planWebhook(ev('payment.expired'), pay('pending'))).toBe('mark_expired'); expect(planWebhook(ev('payment.expired'), pay('paid'))).toBe('ignore');
  });
});

describe('cobrança sandbox', () => {
  it('Pix sandbox é claramente identificado como não pagável', async () => {
    const c = await prov.createCharge({ orderId: 'o', amountCents: 100, method: 'pix', idempotencyKey: 'k', expiresAt: new Date(), customer: { name: 'a', email: 'a@b.co' } });
    expect(prov.sandbox).toBe(true); expect(c.pix?.copyPaste.startsWith('SANDBOX-NAO-PAGAVEL-')).toBe(true); expect(c.providerPaymentId.startsWith('sbx_')).toBe(true);
  });
});

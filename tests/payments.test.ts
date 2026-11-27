import { describe, expect, it } from 'vitest';
import { createSandboxProvider, signPayload } from '@/lib/payments/sandbox';
import { planWebhook, verifyAtProvider } from '@/lib/payments/webhook';
import type { ParsedPaymentEvent } from '@/lib/payments/types';

const SECRET = 'segredo-de-teste-123';
const prov = createSandboxProvider(SECRET);
const h = (v: string | null) => ({ get: (n: string) => (n === 'x-signature' ? v : null) });
const body = JSON.stringify({ id: 'evt_1', type: 'payment.paid', payment_id: 'sbx_1', amount_cents: 61000 });
const now = 1_800_000_000_000;

describe('simulador local: assinatura', () => {
  it('aceita assinatura válida e extrai o evento', () => {
    const r = prov.parseWebhook(body, h(signPayload(SECRET, body, now / 1000)), now);
    expect(r.ok).toBe(true); if (r.ok && r.event.kind === 'payment') { expect(r.event.eventId).toBe('evt_1'); expect(r.event.amountCents).toBe(61000); }
  });
  it('rejeita corpo adulterado, segredo errado e cabeçalho ausente/mal formado', () => {
    expect(prov.parseWebhook(body.replace('61000', '1'), h(signPayload(SECRET, body, now / 1000)), now)).toEqual({ ok: false, reason: 'invalid_signature' });
    expect(prov.parseWebhook(body, h(signPayload('outro', body, now / 1000)), now).ok).toBe(false);
    expect(prov.parseWebhook(body, h(null), now).ok).toBe(false); expect(prov.parseWebhook(body, h('t=1,v1=zz'), now).ok).toBe(false);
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
  it('Pix do simulador é identificado como não pagável', async () => {
    const c = await prov.createCharge({ paymentId: 'p', orderNumber: 1, amountCents: 100, method: 'pix', dueDate: '2026-01-01', customerId: 'local', splits: [] });
    expect(prov.simulator && prov.sandbox).toBe(true); expect(c.pix?.copyPaste.startsWith('SANDBOX-NAO-PAGAVEL-')).toBe(true);
  });
});

describe('decisão sobre eventos', () => {
  const ev = (type: ParsedPaymentEvent['type'], extra: Partial<ParsedPaymentEvent> = {}): ParsedPaymentEvent => ({ kind: 'payment', eventId: 'e', type, providerPaymentId: 'p', raw: {}, ...extra });
  const pay = (status: string, method = 'pix') => ({ id: 'x', status, amount_cents: 61000, order_id: 'o', method });
  it('Pix: RECEIVED confirma; CONFIRMED aguarda (pode ser temporário)', () => {
    expect(planWebhook(ev('payment.paid', { amountCents: 61000, billingType: 'PIX' }), pay('pending'))).toBe('confirm');
    expect(planWebhook(ev('payment.confirmed', { amountCents: 61000, billingType: 'PIX' }), pay('pending'))).toBe('wait');
  });
  it('Cartão: CONFIRMED já confirma o pedido', () => {
    expect(planWebhook(ev('payment.confirmed', { amountCents: 61000, billingType: 'CREDIT_CARD' }), pay('pending', 'credit_card'))).toBe('confirm');
    expect(planWebhook(ev('payment.confirmed', { amountCents: 61000 }), pay('pending', 'credit_card'))).toBe('confirm');
  });
  it('NUNCA confirma valor divergente; reentrega de pago é ignorada; desconhecido é registrado', () => {
    expect(planWebhook(ev('payment.paid', { amountCents: 100 }), pay('pending'))).toBe('amount_mismatch');
    expect(planWebhook(ev('payment.confirmed', { amountCents: 100, billingType: 'CREDIT_CARD' }), pay('pending', 'credit_card'))).toBe('amount_mismatch');
    expect(planWebhook(ev('payment.paid', { amountCents: 61000 }), pay('paid'))).toBe('ignore');
    expect(planWebhook(ev('payment.paid', { amountCents: 1 }), null)).toBe('unknown_payment');
  });
  it('estorno, falha, vencimento e cancelamento só valem no estado certo', () => {
    expect(planWebhook(ev('payment.refunded'), pay('paid'))).toBe('refund'); expect(planWebhook(ev('payment.refunded'), pay('pending'))).toBe('ignore');
    expect(planWebhook(ev('payment.failed'), pay('pending'))).toBe('mark_failed'); expect(planWebhook(ev('payment.failed'), pay('paid'))).toBe('ignore');
    expect(planWebhook(ev('payment.expired'), pay('pending'))).toBe('mark_expired'); expect(planWebhook(ev('payment.expired'), pay('paid'))).toBe('ignore');
    expect(planWebhook(ev('payment.cancelled'), pay('pending'))).toBe('mark_cancelled'); expect(planWebhook(ev('payment.cancelled'), pay('cancelled'))).toBe('ignore');
  });
  it('chargeback, split e reembolso parcial têm tratamento próprio/manual', () => {
    expect(planWebhook(ev('payment.chargeback'), pay('paid'))).toBe('chargeback'); expect(planWebhook(ev('payment.split_done'), pay('paid'))).toBe('split_done');
    expect(planWebhook(ev('payment.partially_refunded'), pay('paid'))).toBe('manual_review'); expect(planWebhook(ev('payment.split_problem'), pay('paid'))).toBe('manual_review');
  });
});

describe('verificação no provedor antes de confirmar', () => {
  const P = { id: 'local-1', status: 'pending', amount_cents: 61000, order_id: 'o', method: 'pix' };
  const mk = (r: Partial<{ status: string; valueCents: number; externalReference: string | null }>) => ({ name: 'x', sandbox: true, simulator: false, requiresSellerWallet: false, createCharge: async () => ({ providerPaymentId: 'p' }), parseWebhook: () => ({ ok: false as const, reason: 'malformed' as const }),
    fetchPayment: async () => ({ status: 'RECEIVED', valueCents: 61000, externalReference: 'local-1', billingType: 'PIX', splits: [], ...r }) });
  it('aceita quando status, valor e referência batem', async () => expect(await verifyAtProvider(mk({}), 'p', P)).toBeNull());
  it('recusa status não pago, valor ou referência divergentes', async () => {
    expect(await verifyAtProvider(mk({ status: 'PENDING' }), 'p', P)).toMatch(/verification_failed/);
    expect(await verifyAtProvider(mk({ valueCents: 1 }), 'p', P)).toMatch(/valor/);
    expect(await verifyAtProvider(mk({ externalReference: 'outro' }), 'p', P)).toMatch(/referência/);
  });
  it('erro de rede na verificação NÃO confirma', async () => { const p = { ...mk({}), fetchPayment: async () => { throw new Error('rede'); } }; expect(await verifyAtProvider(p, 'p', P)).toMatch(/verification_error/); });
  it('provedor sem fetchPayment (simulador) segue sem verificação extra', async () => { const { fetchPayment: _f, ...p } = mk({}); expect(await verifyAtProvider(p, 'p', P)).toBeNull(); });
});

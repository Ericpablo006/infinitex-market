import { createAdminClient } from '@/lib/supabase/admin';
import { getProvider } from './index';
import type { ParsedPaymentEvent, PaymentProvider } from './types';

export type PaymentRow = { id: string; status: string; amount_cents: number; order_id: string; method: string };
export type WebhookPlan = 'confirm' | 'wait' | 'refund' | 'mark_failed' | 'mark_expired' | 'mark_cancelled' | 'chargeback' | 'split_done' | 'manual_review' | 'ignore' | 'amount_mismatch' | 'unknown_payment';

/** Decisão pura (testável): o que fazer com um evento já autenticado, dado o pagamento local. */
export function planWebhook(ev: ParsedPaymentEvent, pay: PaymentRow | null): WebhookPlan {
  if (!pay) return 'unknown_payment';
  switch (ev.type) {
    case 'payment.paid':
      if (ev.amountCents !== undefined && ev.amountCents !== pay.amount_cents) return 'amount_mismatch';   // nunca confirmar valor divergente
      return pay.status === 'paid' ? 'ignore' : 'confirm';
    case 'payment.confirmed': {
      // Cartão: CONFIRMED = pagamento efetuado (saldo ainda não liberado). Pix: CONFIRMED pode ser temporário (bloqueio cautelar) — aguarda RECEIVED.
      const card = ev.billingType ? ['CREDIT_CARD', 'DEBIT_CARD'].includes(ev.billingType) : pay.method === 'credit_card';
      if (!card) return 'wait';
      if (ev.amountCents !== undefined && ev.amountCents !== pay.amount_cents) return 'amount_mismatch';
      return pay.status === 'paid' ? 'ignore' : 'confirm';
    }
    case 'payment.refunded': return pay.status === 'paid' ? 'refund' : 'ignore';
    case 'payment.partially_refunded': return 'manual_review';       // reembolso parcial ainda não é automatizado
    case 'payment.failed': return pay.status === 'pending' ? 'mark_failed' : 'ignore';
    case 'payment.expired': return pay.status === 'pending' ? 'mark_expired' : 'ignore';
    case 'payment.cancelled': return pay.status === 'pending' ? 'mark_cancelled' : 'ignore';
    case 'payment.chargeback': return 'chargeback';
    case 'payment.split_done': return 'split_done';
    case 'payment.split_problem': return 'manual_review';
    default: return 'ignore';
  }
}

/** Confere no provedor (fonte da verdade) antes de confirmar: status, valor e referência precisam bater. */
export async function verifyAtProvider(provider: PaymentProvider, providerPaymentId: string, pay: PaymentRow): Promise<string | null> {
  if (!provider.fetchPayment) return null;
  try {
    const p = await provider.fetchPayment(providerPaymentId);
    if (!['RECEIVED', 'CONFIRMED'].includes(p.status)) return `verification_failed: status ${p.status}`;
    if (p.valueCents !== pay.amount_cents) return 'verification_failed: valor diverge';
    if (p.externalReference !== pay.id) return 'verification_failed: referência diverge';
    return null;
  } catch (e) { return `verification_error: ${(e as Error).message}`; }
}

export type WebhookResult = { status: number; body: { ok: boolean; detail: string } };
const GENERAL: Record<string, string> = { approved: 'approved', rejected: 'rejected', pending: 'pending', awaiting: 'awaiting' };

/** Fluxo único (rota HTTP e simulador): autenticação → persistência/idempotência → ação → registro. */
export async function processWebhook(rawBody: string, headers: { get(name: string): string | null }): Promise<WebhookResult> {
  const provider = getProvider();
  const parsed = provider.parseWebhook(rawBody, headers);
  if (!parsed.ok) return { status: parsed.reason === 'not_configured' ? 503 : parsed.reason === 'malformed' ? 400 : 401, body: { ok: false, detail: parsed.reason } };
  const ev = parsed.event; const db = createAdminClient();

  async function record(type: string, paymentId: string | null) {
    return db.from('payment_events').insert({ provider: provider.name, provider_event_id: ev.eventId, payment_id: paymentId, event_type: type, payload: ev.raw as object, signature_valid: true }).select('id').single();
  }
  async function finish(id: string, error: string | null) { await db.from('payment_events').update({ processed_at: error ? null : new Date().toISOString(), process_error: error }).eq('id', id); }

  if (ev.kind === 'ignored') {
    const r = await record(ev.event, null);
    if (r.error) return r.error.code === '23505' ? { status: 200, body: { ok: true, detail: 'duplicate' } } : { status: 500, body: { ok: false, detail: 'storage_error' } };
    await finish(r.data.id, null); return { status: 200, body: { ok: true, detail: 'ignored' } };
  }

  if (ev.kind === 'account') {
    const r = await record(`account.${ev.general}`, null);
    if (r.error) return r.error.code === '23505' ? { status: 200, body: { ok: true, detail: 'duplicate' } } : { status: 500, body: { ok: false, detail: 'storage_error' } };
    const { error, data } = await db.from('seller_provider_accounts').update({ status: GENERAL[ev.general ?? 'pending'], status_detail: (ev.raw as any)?.accountStatus ?? {}, last_event_at: new Date().toISOString() }).eq('provider', provider.name).eq('provider_account_id', ev.providerAccountId).select('organization_id');
    const err = error?.message ?? ((data ?? []).length === 0 ? 'unknown_account' : null);
    await finish(r.data.id, err); return { status: 200, body: { ok: !err, detail: err ?? 'account_updated' } };
  }

  const { data: pay } = await db.from('payments').select('id, status, amount_cents, order_id, method').eq('provider', provider.name).eq('provider_payment_id', ev.providerPaymentId).maybeSingle();
  // Idempotência: (provedor, evento) único. Reentrega do mesmo evento é reconhecida e não reprocessada.
  const ins = await record(ev.type, pay?.id ?? null);
  if (ins.error) return ins.error.code === '23505' ? { status: 200, body: { ok: true, detail: 'duplicate' } } : { status: 500, body: { ok: false, detail: 'storage_error' } };

  const plan = planWebhook(ev, pay as PaymentRow | null);
  let error: string | null = null;
  if (plan === 'confirm') {
    error = await verifyAtProvider(provider, ev.providerPaymentId, pay as PaymentRow);
    if (!error) error = (await db.rpc('confirm_payment', { p_payment: pay!.id })).error?.message ?? null;
  } else if (plan === 'refund') error = (await db.rpc('refund_payment', { p_payment: pay!.id })).error?.message ?? null;
  else if (plan === 'mark_failed') error = (await db.from('payments').update({ status: 'failed' }).eq('id', pay!.id)).error?.message ?? null;
  else if (plan === 'mark_expired') error = (await db.from('payments').update({ status: 'expired' }).eq('id', pay!.id)).error?.message ?? null;
  else if (plan === 'mark_cancelled') error = (await db.from('payments').update({ status: 'cancelled', provider_cancelled_at: new Date().toISOString() }).eq('id', pay!.id)).error?.message ?? null;
  else if (plan === 'chargeback') error = (await db.rpc('flag_chargeback', { p_payment: pay!.id })).error?.message ?? null;
  else if (plan === 'split_done' && provider.fetchPayment) {
    try {
      const p = await provider.fetchPayment(ev.providerPaymentId); const errs: string[] = [];
      for (const s of p.splits.filter((x) => x.status === 'DONE' && x.externalReference)) {
        const r = await db.rpc('record_provider_payout', { p_seller_order: s.externalReference, p_reference: `${provider.name}:${ev.providerPaymentId}` });
        if (r.error) errs.push(r.error.message);
      }
      error = errs.length ? errs.join('; ') : null;
    } catch (e) { error = `split_fetch_error: ${(e as Error).message}`; }
  }
  else if (plan === 'manual_review') error = `manual_review: ${ev.type} exige tratamento manual`;
  else if (plan === 'amount_mismatch') error = 'amount_mismatch: valor do evento diverge da cobrança';
  else if (plan === 'unknown_payment') error = 'unknown_payment';

  await finish(ins.data.id, error);
  // Falha ao confirmar/reconciliar => 500 (o provedor reenvia). Divergências e desconhecidos ficam registrados e respondem 200.
  if (error && (plan === 'confirm' || plan === 'split_done') && !error.startsWith('verification_failed')) return { status: 500, body: { ok: false, detail: 'processing_error' } };
  return { status: 200, body: { ok: !error, detail: plan } };
}

import { createAdminClient } from '@/lib/supabase/admin';
import { getProvider } from './index';
import type { ParsedWebhook } from './types';

export type PaymentRow = { id: string; status: string; amount_cents: number; order_id: string };
export type WebhookPlan = 'confirm' | 'refund' | 'mark_failed' | 'mark_expired' | 'ignore' | 'amount_mismatch' | 'unknown_payment';

/** Decisão pura (testável): o que fazer com um evento já autenticado, dado o pagamento local. */
export function planWebhook(ev: ParsedWebhook, pay: PaymentRow | null): WebhookPlan {
  if (!pay) return 'unknown_payment';
  if (ev.type === 'payment.paid') {
    if (ev.amountCents !== undefined && ev.amountCents !== pay.amount_cents) return 'amount_mismatch';   // nunca confirmar valor divergente
    return pay.status === 'paid' ? 'ignore' : 'confirm';
  }
  if (ev.type === 'payment.refunded') return pay.status === 'paid' ? 'refund' : 'ignore';
  if (ev.type === 'payment.failed') return pay.status === 'pending' ? 'mark_failed' : 'ignore';
  if (ev.type === 'payment.expired') return pay.status === 'pending' ? 'mark_expired' : 'ignore';
  return 'ignore';
}

export type WebhookResult = { status: number; body: { ok: boolean; detail: string } };

/** Fluxo único usado pela rota HTTP e pelo simulador do sandbox: assinatura → idempotência → ação → registro. */
export async function processWebhook(rawBody: string, headers: { get(name: string): string | null }): Promise<WebhookResult> {
  const provider = getProvider();
  const parsed = provider.parseWebhook(rawBody, headers);
  if (!parsed.ok) {
    const code = parsed.reason === 'not_configured' ? 503 : parsed.reason === 'malformed' ? 400 : 401;
    return { status: code, body: { ok: false, detail: parsed.reason } };
  }
  const ev = parsed.event;
  const db = createAdminClient();
  const { data: pay } = await db.from('payments').select('id, status, amount_cents, order_id').eq('provider', provider.name).eq('provider_payment_id', ev.providerPaymentId).maybeSingle();

  // Idempotência: (provedor, evento) único. Reentrega do mesmo evento é reconhecida e não reprocessada.
  const ins = await db.from('payment_events').insert({ provider: provider.name, provider_event_id: ev.eventId, payment_id: pay?.id ?? null, event_type: ev.type, payload: ev.raw as object, signature_valid: true }).select('id').single();
  if (ins.error) {
    if (ins.error.code === '23505') return { status: 200, body: { ok: true, detail: 'duplicate' } };
    return { status: 500, body: { ok: false, detail: 'storage_error' } };
  }

  const plan = planWebhook(ev, pay as PaymentRow | null);
  let error: string | null = null;
  if (plan === 'confirm') { const r = await db.rpc('confirm_payment', { p_payment: pay!.id }); error = r.error?.message ?? null; }
  else if (plan === 'refund') { const r = await db.rpc('refund_payment', { p_payment: pay!.id }); error = r.error?.message ?? null; }
  else if (plan === 'mark_failed') { const r = await db.from('payments').update({ status: 'failed' }).eq('id', pay!.id); error = r.error?.message ?? null; }
  else if (plan === 'mark_expired') { const r = await db.from('payments').update({ status: 'expired' }).eq('id', pay!.id); error = r.error?.message ?? null; }
  else if (plan === 'amount_mismatch') error = 'amount_mismatch: valor do evento diverge da cobrança';
  else if (plan === 'unknown_payment') error = 'unknown_payment';

  await db.from('payment_events').update({ processed_at: error ? null : new Date().toISOString(), process_error: error }).eq('id', ins.data.id);
  // Erro de processamento => 500 para o provedor reenviar; divergências/desconhecidos são registrados e respondem 200 (não adianta reenviar)
  if (error && plan === 'confirm') return { status: 500, body: { ok: false, detail: 'processing_error' } };
  return { status: 200, body: { ok: !error, detail: error ? plan : plan } };
}

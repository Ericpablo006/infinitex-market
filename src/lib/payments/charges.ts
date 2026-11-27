import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { getProvider } from './index';
import { ProviderError, type PaymentMethod, type Split } from './types';

export class ChargeError extends Error {}
const brDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);   // YYYY-MM-DD

type UserCtx = { id: string; email: string };

/**
 * Cria (ou reaproveita) a cobrança de um pedido no provedor e grava o pagamento local.
 * O pedido já foi validado com a sessão do comprador (RLS) por quem chama; aqui só se usa service_role para escrever.
 */
export async function createChargeForOrder(order: { id: string; number: number; status: string; total_cents: number; payment_deadline: string; buyer_org_id: string | null }, method: PaymentMethod, user: UserCtx) {
  const provider = getProvider(); const db = createAdminClient();
  const { data: existing } = await db.from('payments').select('id, method, status').eq('order_id', order.id).order('created_at');
  const live = (existing ?? []).find((p) => p.status === 'pending');
  if (live?.method === method) return;                                         // já existe cobrança desse tipo
  if (live) { await db.from('payments').update({ status: 'cancelled' }).eq('id', live.id); await cancelProviderCharges(); }   // troca de forma: invalida a anterior

  // Cliente no provedor (CPF/CNPJ obrigatório)
  let customerId = 'local';
  if (provider.ensureCustomer) {
    const { data: known } = await db.from('provider_customers').select('provider_customer_id').eq('user_id', user.id).eq('provider', provider.name).maybeSingle();
    customerId = known?.provider_customer_id ?? '';
    if (!customerId) {
      const { data: prof } = await db.from('profiles').select('full_name, cpf, cnpj, phone').eq('id', user.id).maybeSingle();
      const { data: org } = order.buyer_org_id ? await db.from('organizations').select('legal_name, cnpj, cpf').eq('id', order.buyer_org_id).maybeSingle() : { data: null };
      const doc = org ? (org.cnpj ?? org.cpf) : (prof?.cpf ?? prof?.cnpj);
      if (!doc) throw new ChargeError('Complete seu CPF/CNPJ em Minha conta para pagar.');
      customerId = await provider.ensureCustomer({ externalReference: user.id, name: org?.legal_name ?? prof?.full_name ?? 'Cliente', email: user.email, document: doc, phone: prof?.phone ?? undefined });
      await db.from('provider_customers').upsert({ user_id: user.id, provider: provider.name, provider_customer_id: customerId });
    }
  }

  // Split: cada vendedor recebe o seu líquido (subpedido.seller_net_cents). O restante fica com a plataforma.
  const { data: sos } = await db.from('seller_orders').select('id, organization_id, seller_net_cents').eq('order_id', order.id);
  const splits: Split[] = [];
  if (provider.requiresSellerWallet) {
    const { data: accts } = await db.from('seller_provider_accounts').select('organization_id, wallet_id, status').eq('provider', provider.name).in('organization_id', (sos ?? []).map((s) => s.organization_id));
    for (const so of sos ?? []) {
      const a = accts?.find((x) => x.organization_id === so.organization_id);
      if (!a || a.status !== 'approved') throw new ChargeError('Um dos vendedores ainda não está habilitado para receber pagamentos.');
      if (so.seller_net_cents > 0) splits.push({ walletId: a.wallet_id, amountCents: so.seller_net_cents, reference: so.id });
    }
    if (splits.reduce((a, s) => a + s.amountCents, 0) > order.total_cents) throw new ChargeError('Os repasses excedem o valor do pedido (verifique comissões e cupons).');
  }

  const paymentId = crypto.randomUUID();
  try {
    const charge = await provider.createCharge({ paymentId, orderNumber: order.number, amountCents: order.total_cents, method, dueDate: brDate(new Date(order.payment_deadline)), customerId, splits });
    const { error } = await db.from('payments').insert({
      id: paymentId, order_id: order.id, provider: provider.name, provider_payment_id: charge.providerPaymentId, method, amount_cents: order.total_cents, is_sandbox: provider.sandbox,
      idempotency_key: `order:${order.id}:${method}:${(existing ?? []).length}`, expires_at: order.payment_deadline, invoice_url: charge.invoiceUrl ?? null, pix_payload: charge.pix?.copyPaste ?? null, pix_expires_at: charge.pix?.expiresAt?.toISOString() ?? null,
    });
    if (error) throw new ChargeError('Não foi possível registrar a cobrança.');
  } catch (e) {
    if (e instanceof ChargeError) throw e;
    if (e instanceof ProviderError) throw new ChargeError(e.code === 'rejected' ? `O provedor recusou a cobrança: ${e.message}` : e.code === 'rate_limited' ? 'Muitas requisições ao provedor. Tente novamente em instantes.' : 'Provedor de pagamento indisponível. Tente novamente.');
    throw e;
  }
}

/** Cancela no provedor as cobranças já canceladas/expiradas localmente (evita pagamento tardio). Idempotente. */
export async function cancelProviderCharges(limit = 50): Promise<number> {
  const provider = getProvider(); if (!provider.cancelCharge) return 0;
  const db = createAdminClient();
  const { data } = await db.from('payments').select('id, provider_payment_id').eq('provider', provider.name).in('status', ['cancelled', 'expired']).is('provider_cancelled_at', null).not('provider_payment_id', 'is', null).limit(limit);
  let n = 0;
  for (const p of data ?? []) {
    try { await provider.cancelCharge(p.provider_payment_id!); n++; }
    catch (e) { if (!(e instanceof ProviderError && e.code === 'rejected')) continue; /* indisponível: tenta depois; recusado (ex.: já paga/removida): não insiste */ }
    await db.from('payments').update({ provider_cancelled_at: new Date().toISOString() }).eq('id', p.id);
  }
  return n;
}

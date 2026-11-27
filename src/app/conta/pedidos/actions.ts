'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getProvider, webhookSecret } from '@/lib/payments';
import { signPayload } from '@/lib/payments/sandbox';
import { processWebhook } from '@/lib/payments/webhook';
import type { PaymentMethod } from '@/lib/payments/types';
import { dbMessage } from '@/lib/seller';
import { rateLimit } from '@/lib/ratelimit';

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const enc = encodeURIComponent;
const back = (id: string, erro?: string) => `/conta/pedidos/${id}${erro ? '?erro=' + enc(erro) : ''}`;

/** Cria a cobrança no provedor. O pedido é lido com a sessão do comprador (RLS); a escrita usa service_role no servidor. */
export async function criarCobrancaAction(fd: FormData) {
  const orderId = str(fd, 'orderId'); const method = str(fd, 'method') as PaymentMethod;
  if (!['pix', 'credit_card'].includes(method)) redirect(back(orderId, 'Forma de pagamento inválida.'));
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=' + enc(back(orderId)));
  if (!rateLimit(`charge:${user.id}`, 10, 60_000).ok) redirect(back(orderId, 'Muitas tentativas. Aguarde um instante.'));
  const { data: order } = await supabase.from('orders').select('id, status, total_cents, payment_deadline, buyer_id').eq('id', orderId).eq('buyer_id', user.id).maybeSingle();
  if (!order || order.status !== 'pending_payment' || new Date(order.payment_deadline) <= new Date()) redirect(back(orderId, 'Este pedido não está mais aguardando pagamento.'));
  const db = createAdminClient();
  const { data: existing } = await db.from('payments').select('id, method, status').eq('order_id', orderId).order('created_at');
  const live = (existing ?? []).find((p) => p.status === 'pending');
  if (live?.method === method) redirect(back(orderId));
  if (live) await db.from('payments').update({ status: 'cancelled' }).eq('id', live.id);       // troca de forma: invalida a cobrança anterior
  const provider = getProvider();
  const { data: prof } = await supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
  const key = `order:${orderId}:${method}:${(existing ?? []).length}`;
  try {
    const charge = await provider.createCharge({ orderId, amountCents: order.total_cents, method, idempotencyKey: key, expiresAt: new Date(order.payment_deadline), customer: { name: prof?.full_name ?? '', email: user.email ?? '' } });
    const { error } = await db.from('payments').insert({ order_id: orderId, provider: provider.name, provider_payment_id: charge.providerPaymentId, method, amount_cents: order.total_cents, is_sandbox: provider.sandbox, idempotency_key: key, expires_at: charge.expiresAt.toISOString() });
    if (error) redirect(back(orderId, dbMessage(error, 'Não foi possível criar a cobrança.')));
  } catch (e) {
    if (e && typeof e === 'object' && 'digest' in e) throw e;   // redirect interno do Next
    redirect(back(orderId, 'Não foi possível criar a cobrança. Tente novamente.'));
  }
  revalidatePath(`/conta/pedidos/${orderId}`); redirect(back(orderId));
}

/** SOMENTE sandbox: dispara um webhook assinado contra o mesmo fluxo de produção. Em provedor real esta ação não existe. */
export async function simularPagamentoAction(fd: FormData) {
  const orderId = str(fd, 'orderId');
  const provider = getProvider(); const secret = webhookSecret();
  if (!provider.sandbox) redirect(back(orderId, 'Ação disponível apenas em ambiente de testes.'));
  if (!secret) redirect(back(orderId, 'Defina PAYMENTS_WEBHOOK_SECRET para usar o simulador.'));
  const supabase = await createClient();
  const { data: pay } = await supabase.from('payments').select('id, provider_payment_id, amount_cents, status, orders!inner(buyer_id)').eq('id', str(fd, 'paymentId')).eq('order_id', orderId).maybeSingle();
  if (!pay || pay.status !== 'pending' || !pay.provider_payment_id) redirect(back(orderId, 'Cobrança não encontrada ou já processada.'));
  const outcome = str(fd, 'outcome') === 'failed' ? 'payment.failed' : 'payment.paid';
  const body = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, type: outcome, payment_id: pay.provider_payment_id, amount_cents: pay.amount_cents });
  const sig = signPayload(secret, body);
  const r = await processWebhook(body, { get: (n: string) => (n === 'x-signature' ? sig : null) });
  revalidatePath(`/conta/pedidos/${orderId}`);
  redirect(back(orderId, r.status === 200 ? undefined : `Falha no processamento do webhook (${r.body.detail}).`));
}

export async function cancelarPedidoAction(fd: FormData) {
  const orderId = str(fd, 'orderId');
  const { error } = await (await createClient()).rpc('cancel_pending_order', { p_order: orderId });
  revalidatePath('/', 'layout'); redirect(back(orderId, error ? dbMessage(error, 'Não foi possível cancelar.') : undefined));
}

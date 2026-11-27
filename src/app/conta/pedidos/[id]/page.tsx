import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatBRL, formatDateTime } from '@/lib/br';
import { Alert } from '@/components/ui';
import { ConfirmButton } from '@/components/forms';
import { getProvider } from '@/lib/payments';
import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cancelarPedidoAction, criarCobrancaAction, simularPagamentoAction } from '../actions';

export const metadata = { title: 'Pedido', robots: { index: false } };
const OS: Record<string, string> = { pending_payment: 'Aguardando pagamento', paid: 'Pago', cancelled: 'Cancelado', expired: 'Expirado', refunded: 'Reembolsado', partially_refunded: 'Parcialmente reembolsado' };
const SS: Record<string, string> = { awaiting_payment: 'Aguardando pagamento', confirmed: 'Confirmado', preparing: 'Em preparação', shipped: 'Enviado', delivered: 'Entregue', cancelled: 'Cancelado', returned: 'Devolvido' };
const PS: Record<string, string> = { pending: 'Aguardando', paid: 'Pago', failed: 'Falhou', cancelled: 'Cancelado', expired: 'Expirado', refunded: 'Reembolsado' };

async function confirmarEntrega(fd: FormData) {
  'use server';
  const id = String(fd.get('orderId'));
  const { error } = await (await createClient()).rpc('buyer_confirm_delivery', { p_seller_order: String(fd.get('sellerOrderId')) });
  revalidatePath(`/conta/pedidos/${id}`); redirect(`/conta/pedidos/${id}${error ? '?erro=' + encodeURIComponent('Não foi possível confirmar o recebimento.') : ''}`);
}

export default async function Pedido({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string; erro?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: o } = await supabase.from('orders').select('*, seller_orders(id, status, subtotal_cents, shipping_cents, discount_cents, total_cents, delivery_method, estimated_days, organizations(trade_name), shipments(carrier, tracking_code, status, proof_path), order_items(product_name, variant_name, quantity, unit_price_cents, total_cents)), payments(id, method, status, amount_cents, is_sandbox, provider, provider_payment_id, expires_at, created_at, invoice_url, pix_payload, pix_expires_at)').eq('id', id).maybeSingle();
  if (!o) notFound();
  const pays = [...(o.payments as any[])].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const live = pays.find((p) => p.status === 'pending');
  const open = o.status === 'pending_payment' && new Date(o.payment_deadline) > new Date();
  const provider = getProvider(); const a = o.shipping_address as any;
  const { data: carriers } = await supabase.from('carriers').select('name, tracking_url_template');
  const trackUrl = (c?: string | null, code?: string | null) => { const t = carriers?.find((x) => x.name === c)?.tracking_url_template; return t && code ? t.replace('{code}', encodeURIComponent(code)) : null; };
  const proofs = new Map<string, string | undefined>();
  for (const so of o.seller_orders as any[]) if (so.shipments?.proof_path) proofs.set(so.id, (await supabase.storage.from('delivery-proofs').createSignedUrl(so.shipments.proof_path, 300)).data?.signedUrl);
  return (
    <div className="space-y-5"><div><h1 className="text-2xl font-bold">Pedido #{o.number}</h1><p className="text-sm text-marinho/70">{formatDateTime(o.created_at)} · <strong>{OS[o.status]}</strong></p></div>
      {sp.novo && <Alert kind="success">Pedido criado! Seu estoque está reservado até {formatDateTime(o.payment_deadline)}. Conclua o pagamento abaixo.</Alert>}{sp.erro && <Alert>{sp.erro}</Alert>}
      {o.status === 'paid' && <Alert kind="success">Pagamento confirmado. Os vendedores já foram avisados.</Alert>}
      {o.status === 'expired' && <Alert>O prazo de pagamento expirou e o estoque foi liberado. Faça um novo pedido.</Alert>}

      {open && (
        <section className="card space-y-3"><h2 className="font-semibold">Pagamento — {formatBRL(o.total_cents)}</h2>
          {provider.sandbox && <Alert kind="info"><strong>AMBIENTE DE TESTES.</strong> Nenhum valor real é cobrado.{provider.simulator ? ' Provedor local de simulação.' : ' Asaas Sandbox: o pagamento é simulado no painel do Asaas.'}</Alert>}
          {!live ? (
            <form action={criarCobrancaAction} className="flex flex-wrap items-end gap-3"><input type="hidden" name="orderId" value={o.id} />
              <div><label htmlFor="method" className="label">Forma de pagamento</label><select id="method" name="method" className="input"><option value="pix">Pix</option><option value="credit_card">Cartão de crédito</option></select></div><button className="btn-primary">Gerar cobrança</button></form>
          ) : (
            <div className="space-y-2 text-sm"><p>Cobrança <strong>{live.method === 'pix' ? 'Pix' : 'Cartão'}</strong> criada. Aguardando confirmação do provedor — esta página não confirma o pagamento por conta própria.</p>
              {live.method === 'pix' && live.pix_payload && <div><p className="mb-1 text-xs text-marinho/60">Pix copia e cola{live.pix_expires_at ? ` (válido até ${formatDateTime(live.pix_expires_at)})` : ''}:</p><p className="break-all rounded-lg bg-fundo p-3 font-mono text-xs">{live.pix_payload}</p></div>}
              {live.method === 'credit_card' && live.invoice_url && <p><a className="btn-primary" href={live.invoice_url} target="_blank" rel="noopener noreferrer">Pagar com cartão (ambiente seguro do provedor)</a><span className="mt-1 block text-xs text-marinho/60">Os dados do cartão são digitados na página do provedor; o INFINITEX MARKET nunca os recebe.</span></p>}
              {provider.simulator && live.provider === 'sandbox' && (
                <form action={simularPagamentoAction} className="flex flex-wrap gap-2"><input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="paymentId" value={live.id} />
                  <button name="outcome" value="paid" className="btn-outline">Simular pagamento aprovado (teste)</button><button name="outcome" value="failed" className="btn-outline">Simular falha (teste)</button></form>)}
              <form action={criarCobrancaAction} className="flex items-end gap-2"><input type="hidden" name="orderId" value={o.id} /><label className="sr-only" htmlFor="m2">Trocar forma</label><select id="m2" name="method" className="input max-w-[200px]"><option value="pix">Pix</option><option value="credit_card">Cartão de crédito</option></select><button className="btn-outline text-xs">Trocar forma de pagamento</button></form></div>)}
          <form action={cancelarPedidoAction}><input type="hidden" name="orderId" value={o.id} /><ConfirmButton message="Cancelar este pedido e liberar o estoque?">Cancelar pedido</ConfirmButton></form></section>)}

      {(o.seller_orders as any[]).map((so) => (
        <section key={so.id} className="card text-sm"><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">{so.organizations?.trade_name}</h2><span className="font-medium">{SS[so.status]}</span></div>
          <ul className="my-2 list-disc pl-5">{so.order_items.map((it: any, i: number) => <li key={i}>{it.quantity} × {it.product_name} — {formatBRL(it.total_cents)}</li>)}</ul>
          <p className="text-marinho/70">Frete {formatBRL(so.shipping_cents)}{so.estimated_days != null ? ` · prazo estimado ${so.estimated_days} dia(s)` : ''}{so.discount_cents > 0 ? ` · desconto ${formatBRL(so.discount_cents)}` : ''} · Total {formatBRL(so.total_cents)}</p>
          {so.shipments?.tracking_code && <p>Rastreio: {so.shipments.carrier} <strong>{so.shipments.tracking_code}</strong>{trackUrl(so.shipments.carrier, so.shipments.tracking_code) && <> · <a className="text-verde-500 underline" href={trackUrl(so.shipments.carrier, so.shipments.tracking_code)!} target="_blank" rel="noopener noreferrer">acompanhar</a></>}</p>}
          {proofs.get(so.id) && <p><a className="text-verde-500 underline" href={proofs.get(so.id)} target="_blank" rel="noopener noreferrer">Ver comprovante de entrega</a></p>}
          <div className="mt-2 flex flex-wrap gap-2">{so.status === 'shipped' && <form action={confirmarEntrega}><input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="sellerOrderId" value={so.id} /><button className="btn-primary text-xs">Confirmar que recebi</button></form>}
            {['confirmed', 'preparing', 'shipped', 'delivered'].includes(so.status) && <Link href={`/conta/suporte?pedido=${so.id}`} className="btn-outline text-xs">Problema com este pedido? Abrir chamado</Link>}</div></section>))}
      <section className="card text-sm"><h2 className="mb-1 font-semibold">Entrega</h2><p>{a.recipient} — {a.street}, {a.number}{a.complement ? `, ${a.complement}` : ''} · {a.district} · {a.city}/{a.state} · CEP {a.cep}</p>
        <div className="mt-3 flex justify-between border-t border-prata/60 pt-2"><span>Subtotal {formatBRL(o.subtotal_cents)} · Frete {formatBRL(o.shipping_cents)} · Desconto {formatBRL(o.discount_cents)}</span><strong>Total {formatBRL(o.total_cents)}</strong></div></section>
      {pays.length > 0 && <section className="card text-sm"><h2 className="mb-1 font-semibold">Histórico de pagamentos</h2><ul>{pays.map((p) => <li key={p.id}>{formatDateTime(p.created_at)} — {p.method === 'pix' ? 'Pix' : 'Cartão'} {formatBRL(p.amount_cents)}: {PS[p.status]}{p.is_sandbox ? ' (teste)' : ''}</li>)}</ul></section>}
    </div>);
}

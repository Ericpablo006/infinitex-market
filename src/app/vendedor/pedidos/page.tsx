import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext, dbMessage } from '@/lib/seller';
import { can } from '@/lib/rbac';
import { formatBRL, formatDateTime } from '@/lib/br';
import { Alert } from '@/components/ui';
import { z } from 'zod';

export const metadata = { title: 'Pedidos recebidos', robots: { index: false } };
const SS: Record<string, string> = { awaiting_payment: 'Aguardando pagamento', confirmed: 'Confirmado', preparing: 'Em preparação', shipped: 'Enviado', delivered: 'Entregue', cancelled: 'Cancelado', returned: 'Devolvido' };
const NEXT: Record<string, [string, string]> = { confirmed: ['preparing', 'Iniciar preparação'], preparing: ['shipped', 'Marcar como enviado'], shipped: ['delivered', 'Confirmar entrega'] };

async function avancar(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  const { error } = await (await createClient()).rpc('seller_advance_order', { p_seller_order: String(fd.get('id')), p_status: String(fd.get('status')) });
  revalidatePath('/vendedor/pedidos');
  redirect(`/vendedor/pedidos?org=${org}${error ? '&erro=' + encodeURIComponent(dbMessage(error, 'Transição não permitida.')) : ''}`);
}
async function rastreio(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  const p = z.object({ carrier: z.string().trim().max(80), code: z.string().trim().max(60) }).safeParse({ carrier: fd.get('carrier'), code: fd.get('code') });
  if (p.success) await (await createClient()).from('shipments').update({ carrier: p.data.carrier || null, tracking_code: p.data.code || null }).eq('seller_order_id', String(fd.get('id')));
  revalidatePath('/vendedor/pedidos'); redirect(`/vendedor/pedidos?org=${org}`);
}

export default async function Pedidos({ searchParams }: { searchParams: Promise<{ org?: string; erro?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  if (!can(ctx.role, 'orders.read') && !can(ctx.role, 'orders.manage')) return <Alert>Sem permissão para ver pedidos.</Alert>;
  const manage = can(ctx.role, 'orders.manage');
  const { data } = await (await createClient()).from('seller_orders').select('id, status, subtotal_cents, shipping_cents, total_cents, seller_net_cents, commission_cents, commission_bps, delivery_method, shipping_address, created_at, shipments(carrier, tracking_code), order_items(product_name, quantity, unit_price_cents)').eq('organization_id', ctx.org.id).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(100);
  const rows = (data ?? []) as any[];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Pedidos recebidos</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      <p className="text-sm text-marinho/70">Pedidos só aparecem aqui depois do pagamento confirmado pelo provedor. Pedidos aguardando pagamento ficam com o estoque reservado, mas ainda não devem ser preparados.</p>
      {rows.length === 0 ? <div className="card text-sm">Nenhum pedido ainda.</div> : rows.map((r) => {
        const a = r.shipping_address, nx = NEXT[r.status]; const hid = <><input type="hidden" name="orgId" value={ctx.org.id} /><input type="hidden" name="id" value={r.id} /></>;
        return (<section key={r.id} className="card space-y-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{formatDateTime(r.created_at)}</strong><span className="font-medium">{SS[r.status]}</span></div>
          <ul className="list-disc pl-5">{r.order_items.map((it: any, i: number) => <li key={i}>{it.quantity} × {it.product_name} ({formatBRL(it.unit_price_cents)})</li>)}</ul>
          <p>Total do pedido {formatBRL(r.total_cents)} · Comissão ({(r.commission_bps / 100).toFixed(2)}%) {formatBRL(r.commission_cents)} · <strong>Líquido a receber {formatBRL(r.seller_net_cents)}</strong></p>
          <p className="text-marinho/70">Entrega: {a.recipient} — {a.street}, {a.number} · {a.district} · {a.city}/{a.state} · CEP {a.cep}</p>
          {manage && nx && <form action={avancar}>{hid}<input type="hidden" name="status" value={nx[0]} /><button className="btn-primary text-xs">{nx[1]}</button></form>}
          {manage && ['preparing', 'shipped', 'delivered'].includes(r.status) && <form action={rastreio} className="flex flex-wrap items-end gap-2">{hid}<div><label className="label" htmlFor={`c${r.id}`}>Transportadora</label><input id={`c${r.id}`} name="carrier" defaultValue={r.shipments?.carrier ?? ''} className="input" /></div><div><label className="label" htmlFor={`t${r.id}`}>Código de rastreio</label><input id={`t${r.id}`} name="code" defaultValue={r.shipments?.tracking_code ?? ''} className="input" /></div><button className="btn-outline text-xs">Salvar rastreio</button></form>}</section>);
      })}</div>);
}

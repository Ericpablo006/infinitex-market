import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { formatBRL, formatDateTime } from '@/lib/br';

export const metadata = { title: 'Meus pedidos', robots: { index: false } };
const OS: Record<string, string> = { pending_payment: 'Aguardando pagamento', paid: 'Pago', cancelled: 'Cancelado', expired: 'Expirado', refunded: 'Reembolsado', partially_refunded: 'Parcialmente reembolsado' };
const SS: Record<string, string> = { awaiting_payment: 'Aguardando pagamento', confirmed: 'Confirmado', preparing: 'Em preparação', shipped: 'Enviado', delivered: 'Entregue', cancelled: 'Cancelado', returned: 'Devolvido' };
export default async function Pedidos() {
  const { data } = await (await createClient()).from('orders').select('id, number, status, total_cents, shipping_cents, discount_cents, created_at, seller_orders(id, status, total_cents, delivery_method, organizations(trade_name), shipments(carrier, tracking_code), order_items(product_name, quantity, unit_price_cents))').order('created_at', { ascending: false }).limit(50);
  const rows = (data ?? []) as any[];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Meus pedidos</h1>
      {rows.length === 0 ? <div className="card text-sm">Você ainda não fez compras. Adicione produtos ao carrinho para comprar.</div> : rows.map((o) => (
        <details key={o.id} className="card text-sm"><summary className="cursor-pointer"><strong>Pedido #{o.number}</strong> · {formatDateTime(o.created_at)} · {formatBRL(o.total_cents)} · {OS[o.status]} · <Link href={`/conta/pedidos/${o.id}`} className="text-verde-500 underline">{o.status === 'pending_payment' ? 'Pagar' : 'Detalhes'}</Link></summary>
          <div className="mt-3 space-y-3">{o.seller_orders.map((so: any) => (<div key={so.id} className="rounded-lg border border-prata/60 p-3"><p className="font-medium">{so.organizations?.trade_name} — {SS[so.status]}</p>
            <ul className="list-disc pl-5">{so.order_items.map((it: any, i: number) => <li key={i}>{it.quantity} × {it.product_name} ({formatBRL(it.unit_price_cents)})</li>)}</ul>
            {so.shipments?.tracking_code && <p>Rastreio: {so.shipments.carrier} {so.shipments.tracking_code}</p>}</div>))}
            <p className="text-marinho/70">Frete {formatBRL(o.shipping_cents)} · Desconto {formatBRL(o.discount_cents)}</p></div></details>))}</div>);
}

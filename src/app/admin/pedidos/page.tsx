import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { formatBRL, formatDateTime } from '@/lib/br';

const OS: Record<string, string> = { pending_payment: 'Aguardando pagamento', paid: 'Pago', cancelled: 'Cancelado', expired: 'Expirado', refunded: 'Reembolsado', partially_refunded: 'Parc. reembolsado' };
export default async function Pedidos({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdmin('dashboard'); const sp = await searchParams;
  let q = (await createClient()).from('orders').select('id, number, status, total_cents, created_at, seller_orders(status, organizations(trade_name))').order('created_at', { ascending: false }).limit(100);
  if (sp.status && OS[sp.status]) q = q.eq('status', sp.status);
  const { data } = await q;
  return (<div className="space-y-4"><h1 className="text-2xl font-bold">Pedidos</h1>
    <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filtro"><a className="btn-outline" href="/admin/pedidos">Todos</a>{Object.entries(OS).map(([k, l]) => <a key={k} className="btn-outline" href={`/admin/pedidos?status=${k}`}>{l}</a>)}</nav>
    {(data ?? []).length === 0 ? <div className="card text-sm">Nenhum pedido.</div> : <ul className="space-y-2">{((data ?? []) as any[]).map((o) => <li key={o.id} className="card text-sm"><strong>#{o.number}</strong> · {formatDateTime(o.created_at)} · {formatBRL(o.total_cents)} · {OS[o.status]}<p className="text-marinho/60">{o.seller_orders.map((s: any) => `${s.organizations?.trade_name} (${s.status})`).join(' · ')}</p></li>)}</ul>}</div>);
}

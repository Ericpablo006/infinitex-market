import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import Link from 'next/link';

export default async function Dashboard() {
  const { org, store } = await getSellerContext();
  const supabase = await createClient();
  const count = async (table: string, f: (q: any) => any) => (await f(supabase.from(table).select('id', { count: 'exact', head: true }))).count ?? 0;
  const sales = (await supabase.from('seller_orders').select('seller_net_cents').eq('organization_id', org.id).in('status', ['confirmed', 'preparing', 'shipped', 'delivered'])).data ?? [];
  const [active, pending, drafts, lowStock, orders, quotes, plan] = await Promise.all([
    count('products', (q) => q.eq('organization_id', org.id).eq('status', 'active').is('deleted_at', null).eq('approval', 'approved')),
    count('products', (q) => q.eq('organization_id', org.id).eq('approval', 'pending').is('deleted_at', null)),
    count('products', (q) => q.eq('organization_id', org.id).eq('status', 'draft').is('deleted_at', null)),
    supabase.from('inventory').select('variant_id, quantity_on_hand, quantity_reserved, low_stock_threshold').eq('organization_id', org.id)
      .then((r) => (r.data ?? []).filter((i) => i.quantity_on_hand - i.quantity_reserved <= i.low_stock_threshold).length),
    count('seller_orders', (q) => q.eq('organization_id', org.id)),
    count('quotes', (q) => q.eq('seller_org_id', org.id).in('status', ['requested', 'in_analysis'])),
    supabase.from('subscriptions').select('plan_code, max_active_listings_snapshot, current_period_end').eq('organization_id', org.id).in('status', ['active', 'past_due']).maybeSingle().then((r) => r.data),
  ]);
  const cards: [string, number | string, string?][] = [
    ['Produtos publicados', active], ['Em análise', pending], ['Rascunhos', drafts], ['Estoque baixo/zerado', lowStock],
    ['Pedidos recebidos', orders], ['Vendas confirmadas', sales.length], ['Receita líquida (confirmada)', new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(sales.reduce((a, x) => a + x.seller_net_cents, 0) / 100)], ['Orçamentos a responder', quotes],
  ];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Visão geral</h1>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">{cards.map(([l, v]) => <li key={l} className="card"><p className="text-sm text-marinho/60">{l}</p><p className="text-3xl font-extrabold text-verde">{v}</p></li>)}</ul>
      <section className="card text-sm"><p>Plano: <strong>{plan?.plan_code ?? '—'}</strong> · limite de anúncios ativos: <strong>{plan?.max_active_listings_snapshot ?? '—'}</strong></p>
        <p className="mt-1 text-marinho/60">Repasses e extratos detalhados chegam na Etapa 5.</p></section>
      <p className="text-sm">Sua vitrine pública: <Link className="text-verde-500 underline" href={`/empresas/${store.slug}`}>/empresas/{store.slug}</Link></p>
    </div>
  );
}

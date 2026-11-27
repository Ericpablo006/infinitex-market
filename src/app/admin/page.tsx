import { createClient } from '@/lib/supabase/server';
import { formatBRL } from '@/lib/br';
import { requireAdmin } from '@/lib/admin';
import { Alert } from '@/components/ui';

type D = Record<string, any>;
export default async function Painel() {
  await requireAdmin('dashboard');
  const { data, error } = await (await createClient()).rpc('admin_dashboard');
  if (error || !data) return <Alert>Não foi possível carregar os indicadores.</Alert>;
  const d = data as D;
  const cards: [string, string | number][] = [
    ['Empresas cadastradas', d.orgs_total], ['Empresas ativas', d.orgs_active], ['Aguardando aprovação', d.orgs_pending], ['Usuários', d.buyers], ['Vendedores com anúncios', d.sellers],
    ['Produtos publicados', d.products_published], ['Serviços publicados', d.services_published], ['Pedidos', d.orders_total], ['Pedidos pagos', d.orders_paid],
    ['Orçamentos', `${d.quotes_total} (${d.quotes_accepted} aceitos)`], ['Volume comercializado', formatBRL(d.gmv_cents)], ['Comissões', formatBRL(d.commission_cents)],
    ['Assinaturas (receita)', formatBRL(d.subscription_cents)], ['Receita líquida da plataforma', formatBRL(d.platform_revenue_cents)], ['Repasses agendados', formatBRL(d.payouts_scheduled_cents)], ['Chamados abertos', d.tickets_open],
  ];
  const days = (d.orders_by_day ?? []) as { d: string; orders: number; gmv: number }[];
  const max = Math.max(1, ...days.map((x) => x.orders));
  const plans = Object.entries(d.subscriptions_by_plan ?? {}) as [string, number][];
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Painel da plataforma</h1>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">{cards.map(([l, v]) => <li key={l} className="card"><p className="text-xs text-marinho/60">{l}</p><p className="text-xl font-extrabold text-verde">{v}</p></li>)}</ul>
      <section className="card"><h2 className="mb-3 font-semibold">Pedidos por dia (últimos 30 dias)</h2>
        {days.length === 0 ? <p className="text-sm text-marinho/60">Sem pedidos no período.</p> : (
          <figure><svg viewBox={`0 0 ${days.length * 24 + 10} 120`} role="img" aria-label="Gráfico de barras: pedidos por dia" className="h-40 w-full">
            {days.map((x, i) => { const h = (x.orders / max) * 90; return <g key={x.d}><rect x={i * 24 + 5} y={100 - h} width="18" height={h} rx="3" fill="#347B56"><title>{`${x.d}: ${x.orders} pedido(s), ${formatBRL(x.gmv)} pagos`}</title></rect></g>; })}
            <line x1="0" y1="100" x2={days.length * 24 + 10} y2="100" stroke="#B9C2C5" /></svg>
            <figcaption className="text-xs text-marinho/60">Altura = número de pedidos (máx. {max}). Passe o mouse para ver valores pagos.</figcaption></figure>)}</section>
      <section className="card text-sm"><h2 className="mb-2 font-semibold">Assinaturas por plano</h2>{plans.length === 0 ? 'Nenhuma.' : <ul>{plans.map(([p, n]) => <li key={p}>{p}: <strong>{n}</strong></li>)}</ul>}</section></div>);
}

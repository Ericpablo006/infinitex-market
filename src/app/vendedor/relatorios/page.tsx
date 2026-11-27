import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { can } from '@/lib/rbac';
import { formatBRL, formatDate } from '@/lib/br';
import { Alert } from '@/components/ui';
import type { Report } from '@/lib/ai/insights';

export const metadata = { title: 'Relatórios', robots: { index: false } };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const SS: Record<string, string> = { awaiting_payment: 'Aguardando pagamento', confirmed: 'Confirmado', preparing: 'Em preparação', shipped: 'Enviado', delivered: 'Entregue', cancelled: 'Cancelado', returned: 'Devolvido' };

export default async function Relatorios({ searchParams }: { searchParams: Promise<{ org?: string; de?: string; ate?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  if (!can(ctx.role, 'reports.read')) return <Alert>Seu papel não tem acesso a relatórios.</Alert>;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.ate ?? '') ? sp.ate! : iso(new Date());
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.de ?? '') ? sp.de! : iso(new Date(Date.now() - 29 * 86_400_000));
  const { data, error } = await (await createClient()).rpc('seller_report', { p_org: ctx.org.id, p_from: from, p_to: to });
  if (error) return <div className="space-y-3"><h1 className="text-2xl font-bold">Relatórios</h1><Alert>{error.code === 'P0001' ? error.message : 'Não foi possível gerar o relatório.'}</Alert><Link href={`/vendedor/assinatura?org=${ctx.org.id}`} className="btn-primary">Ver planos</Link></div>;
  const r = data as Report & { by_day: { d: string; orders: number; net_cents: number }[]; totals: Report['totals'] & { shipping_cents: number } };
  const max = Math.max(1, ...r.by_day.map((x) => x.net_cents));
  const cards: [string, string][] = [['Vendas confirmadas', String(r.totals.orders)], ['Faturamento (produtos)', formatBRL(r.totals.gross_cents)], ['Comissões', formatBRL(r.totals.commission_cents)], ['Receita líquida', formatBRL(r.totals.net_cents)], ['Ticket médio', formatBRL(r.totals.avg_ticket_cents)]];
  const q = r.quotes; const base = `?org=${ctx.org.id}&de=${from}&ate=${to}`;
  return (
    <div className="space-y-5"><div className="flex flex-wrap items-end justify-between gap-3"><h1 className="text-2xl font-bold">Relatórios</h1>
      <form className="flex flex-wrap items-end gap-2"><input type="hidden" name="org" value={ctx.org.id} /><div><label className="label" htmlFor="de">De</label><input id="de" name="de" type="date" defaultValue={from} className="input" /></div><div><label className="label" htmlFor="ate">Até</label><input id="ate" name="ate" type="date" defaultValue={to} className="input" /></div><button className="btn-outline">Aplicar</button></form></div>
      <p className="text-xs text-marinho/60">Período {formatDate(from + 'T12:00:00')} a {formatDate(to + 'T12:00:00')}. Considera vendas com pagamento confirmado.</p>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">{cards.map(([l, v]) => <li key={l} className="card"><p className="text-xs text-marinho/60">{l}</p><p className="text-lg font-extrabold text-verde">{v}</p></li>)}</ul>
      <section className="card"><h2 className="mb-2 font-semibold">Receita líquida por dia</h2>{r.by_day.length === 0 ? <p className="text-sm text-marinho/60">Sem vendas no período.</p> : <figure><svg viewBox={`0 0 ${r.by_day.length * 24 + 10} 120`} role="img" aria-label="Receita líquida por dia" className="h-36 w-full">{r.by_day.map((x, i) => { const h = (x.net_cents / max) * 90; return <rect key={x.d} x={i * 24 + 5} y={100 - h} width="18" height={h} rx="3" fill="#174D38"><title>{`${x.d}: ${formatBRL(x.net_cents)} (${x.orders} venda(s))`}</title></rect>; })}<line x1="0" y1="100" x2={r.by_day.length * 24 + 10} y2="100" stroke="#B9C2C5" /></svg></figure>}</section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card text-sm"><h2 className="mb-2 font-semibold">Produtos mais vendidos</h2>{r.top_products.length === 0 ? 'Sem dados.' : <ol className="list-decimal pl-5">{r.top_products.map((p) => <li key={p.name}>{p.name} — {p.quantity} un · {formatBRL(p.revenue_cents)}</li>)}</ol>}</section>
        <section className="card text-sm"><h2 className="mb-2 font-semibold">Orçamentos</h2><ul><li>Recebidos: {q.received}</li><li>Com proposta enviada: {q.with_proposal}</li><li>Aceitos: {q.accepted}{q.received ? ` (${Math.round((q.accepted / q.received) * 100)}%)` : ''}</li><li>Recusados: {q.rejected} · Expirados: {q.expired}</li></ul></section>
        <section className="card text-sm"><h2 className="mb-2 font-semibold">Pedidos por status</h2>{Object.keys(r.order_status).length === 0 ? 'Sem pedidos.' : <ul>{Object.entries(r.order_status).map(([k, n]) => <li key={k}>{SS[k] ?? k}: {n}</li>)}</ul>}</section>
        <section className="card text-sm"><h2 className="mb-2 font-semibold">Estoque baixo ou zerado</h2>{r.low_stock.length === 0 ? 'Nenhum.' : <ul>{r.low_stock.map((p) => <li key={p.name}>{p.name}: {p.available}</li>)}</ul>}</section></div>
      <div className="flex flex-wrap gap-2"><a className="btn-outline" href={`/vendedor/relatorios/exportar${base}&tipo=vendas`}>Baixar vendas (CSV)</a><a className="btn-outline" href={`/vendedor/relatorios/exportar${base}&tipo=produtos`}>Baixar produtos (CSV)</a><Link className="btn-primary" href={`/vendedor/ia?org=${ctx.org.id}`}>✨ Análise com IA</Link></div></div>);
}
